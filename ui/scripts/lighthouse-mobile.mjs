// Phone Lighthouse with one fixed setup, so before/after numbers can be compared.
//
//   node scripts/lighthouse-mobile.mjs <label> [baseUrl|-] [runs] [compareDir]   (run from ui/)
//
// With compareDir (another checkout with its own production build, e.g. `main`)
// both builds are served side by side and every page is measured on both in
// turn within each round (`<page>` and `<page>@base`), so drift hits both.
//
// - Lighthouse 13.8.0 defaults for a phone: mobile form factor, simulated
//   throttling (slow 4G, CPU slowdown multiplier left at its default of 4),
//   Chrome headless=new, a fresh profile per run (a first-time visitor).
// - Every batch also measures a tiny static page served by this script (the
//   "floor"): what this machine scores when the page does almost nothing.
// - Pages are measured round-robin (floor, /start, /board-meeting, a channel,
//   a DM, floor, …) so a slow minute hits every page, not one.
// - Before each round the CPU load of the whole machine is sampled for one
//   second and written next to the results; a round that starts above 30% is
//   waited out (up to a minute) and the load is recorded either way.
// - Without baseUrl it serves the current production build itself
//   (`DEMO_MODE=true npm run build` first) on port 3491 and stops it after.
//
// - On a laptop with performance and efficiency cores the benchmark index of a
//   run jumps between two levels depending on where Chrome is scheduled. Pin
//   the whole run (Chrome inherits it) to the performance cores, for example on
//   a 12th-gen Intel P-series laptop (6 P-cores = logical CPUs 0-11): cmd /c
//   "start /b /wait /affinity FFF node scripts/lighthouse-mobile.mjs <label>". The benchmark index of each run is
//   recorded, so a run on a slow core still shows up.
//
// LH_PRESET=desktop runs the same loop with Lighthouse's desktop preset instead.
//
// Output: .lighthouse/<label>/runs.json (every run) and summary.json (median,
// min, max per page). Browser: installed Google Chrome, or CHROME_PATH.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { cpus } from 'node:os'
import { join } from 'node:path'

const label = process.argv[2] ?? 'run'
const remote = process.argv[3] && process.argv[3] !== '-' ? process.argv[3].replace(/\/$/, '') : null
const RUNS = Number(process.argv[4] ?? 7)
const PORT = 3491
const FLOOR_PORT = 3492
const BASE = remote ?? `http://localhost:${PORT}`
const OUT = join('.lighthouse', label)
const LH = 'lighthouse@13.8.0'
const COMPARE = process.argv[5] ?? null
const BASE_PORT = 3493
const PAGES = [['floor', `http://localhost:${FLOOR_PORT}/`]]
for (const [page, path] of [
  ['start', '/start'],
  ['board', '/board-meeting'],
  ['channel', '/channels/maple-bakery'],
  ['dm', '/dm/Morgan'],
]) {
  PAGES.push([page, `${BASE}${path}`])
  if (COMPARE) PAGES.push([`${page}@base`, `http://localhost:${BASE_PORT}${path}`])
}

const FLOOR_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Floor</title><meta name="description" content="Calibration page"></head><body><main><h1>Floor</h1><p>A static page with no script, used to see what this machine scores at best.</p></main></body></html>`

function cpuLoad(ms = 1000) {
  const snap = () => cpus().reduce((a, c) => ({ idle: a.idle + c.times.idle, total: a.total + Object.values(c.times).reduce((x, y) => x + y, 0) }), { idle: 0, total: 0 })
  const a = snap()
  return new Promise((resolve) =>
    setTimeout(() => {
      const b = snap()
      resolve(Math.round((1 - (b.idle - a.idle) / (b.total - a.total)) * 1000) / 10)
    }, ms),
  )
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function run(args) {
  // Asynchronous, so the floor page server in this process keeps answering.
  return new Promise((resolve) => {
    const child = spawn('npx', args, { shell: process.platform === 'win32', stdio: ['ignore', 'ignore', 'pipe'], env: process.env })
    let stderr = ''
    child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (status) => resolve({ status, stderr }))
  })
}

async function lighthouse(url, file) {
  const chromeFlags = '--headless=new --no-first-run --no-default-browser-check'
  const args = [
    '-y',
    LH,
    url,
    '--quiet',
    '--output=json',
    `--output-path=${file}`,
    '--only-categories=performance,accessibility,best-practices,seo',
    ...(process.env.LH_PRESET === 'desktop' ? ['--preset=desktop'] : ['--form-factor=mobile', '--throttling-method=simulate']),
    `--chrome-flags=${chromeFlags}`,
  ]
  const r = await run(args)
  if (r.status !== 0) throw new Error(`lighthouse failed for ${url}: ${r.stderr.slice(-500)}`)
  const j = JSON.parse(readFileSync(file, 'utf8'))
  const a = j.audits
  return {
    perf: Math.round(j.categories.performance.score * 100),
    a11y: Math.round(j.categories.accessibility.score * 100),
    bp: Math.round(j.categories['best-practices'].score * 100),
    seo: Math.round(j.categories.seo.score * 100),
    kib: Math.round(a['total-byte-weight'].numericValue / 1024),
    fcp: Math.round(a['first-contentful-paint'].numericValue),
    lcp: Math.round(a['largest-contentful-paint'].numericValue),
    tbt: Math.round(a['total-blocking-time'].numericValue),
    cls: Math.round(a['cumulative-layout-shift'].numericValue * 1000) / 1000,
    si: Math.round(a['speed-index'].numericValue),
    bootup: Math.round(a['bootup-time'].numericValue),
    mainThread: Math.round(a['mainthread-work-breakdown'].numericValue),
    benchmarkIndex: j.environment?.benchmarkIndex,
  }
}

const floor = createServer((_, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(FLOOR_HTML)
}).listen(FLOOR_PORT)

const serve = (cwd, port) =>
  spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { cwd, env: { ...process.env, DEMO_MODE: 'true' }, stdio: 'ignore' })
const server = remote ? null : serve(process.cwd(), PORT)
const baseServer = COMPARE ? serve(COMPARE, BASE_PORT) : null

async function waitFor(url) {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(url)).ok) return
    } catch {}
    if (i > 60) throw new Error(`${url} did not start`)
    await new Promise((r) => setTimeout(r, 500))
  }
}

try {
  await waitFor(`${BASE}/start`)
  if (COMPARE) await waitFor(`http://localhost:${BASE_PORT}/start`)
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  // Warm the server (first requests compile nothing in production, but fill caches).
  for (const [, url] of PAGES.slice(1)) await fetch(url).then((r) => r.text())

  const runs = []
  for (let round = 0; round < RUNS; round++) {
    let load = await cpuLoad()
    for (let w = 0; load > 30 && w < 12; w++) {
      await new Promise((r) => setTimeout(r, 5000))
      load = await cpuLoad()
    }
    for (const [page, url] of PAGES) {
      const r = await lighthouse(url, join(OUT, `${page}-${round}.json`))
      runs.push({ round, page, cpuLoadBefore: load, ...r })
      console.log(`${label} r${round} ${page.padEnd(12)} perf ${r.perf} tbt ${r.tbt} lcp ${r.lcp} cls ${r.cls} a11y ${r.a11y} bi ${r.benchmarkIndex} (cpu ${load}%)`)
    }
  }
  writeFileSync(join(OUT, 'runs.json'), JSON.stringify(runs, null, 2))
  const summary = {}
  for (const [page] of PAGES) {
    const rs = runs.filter((r) => r.page === page)
    const stat = (k) => ({ median: median(rs.map((r) => r[k])), min: Math.min(...rs.map((r) => r[k])), max: Math.max(...rs.map((r) => r[k])) })
    summary[page] = { runs: rs.length, perf: stat('perf'), tbt: stat('tbt'), lcp: stat('lcp'), fcp: stat('fcp'), cls: stat('cls'), a11y: stat('a11y'), bp: stat('bp'), seo: stat('seo'), kib: stat('kib'), bootup: stat('bootup'), mainThread: stat('mainThread'), benchmarkIndex: stat('benchmarkIndex') }
  }
  summary.cpuLoadBefore = runs.filter((r) => r.page === 'floor').map((r) => r.cpuLoadBefore)
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify(summary, null, 2))
  for (const [page] of PAGES) {
    const s = summary[page]
    console.log(`${page.padEnd(12)} perf ${s.perf.median} (${s.perf.min}–${s.perf.max})  tbt ${s.tbt.median} (${s.tbt.min}–${s.tbt.max})  lcp ${s.lcp.median}  cls ${s.cls.max}  a11y ${s.a11y.min}`)
  }
} finally {
  server?.kill()
  baseServer?.kill()
  floor.close()
}
