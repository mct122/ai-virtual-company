// Unit tests for the JA/EN switch: language logic, and a source scan that fails if any
// Japanese UI text is shown without an English version.
// Run: npm run test:i18n   (Node 22.6+ loads the .ts module with built-in type stripping)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_LANG, DEPARTMENT_EN, LANG_STORAGE_KEY, departmentLabel, localeOf, normalizeLang, pickField, translate,
} from "../lib/i18n-core.ts";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const UI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const JA = /[぀-ヿ㐀-鿿！-｠]/;

test("English is the default and unknown values fall back to it", () => {
  assert.equal(DEFAULT_LANG, "en");
  assert.equal(LANG_STORAGE_KEY, "vc_lang");
  for (const v of [null, undefined, "", "fr", "JA", 1]) assert.equal(normalizeLang(v), "en");
  assert.equal(normalizeLang("ja"), "ja");
  assert.equal(normalizeLang("en"), "en");
});

test("translate picks the string for the language", () => {
  assert.equal(translate("ja", "保存", "Save"), "保存");
  assert.equal(translate("en", "保存", "Save"), "Save");
});

test("pickField uses *_en in English and falls back to the original", () => {
  const msg = { content: "おはよう", content_en: "Good morning" };
  assert.equal(pickField(msg, "content", "en"), "Good morning");
  assert.equal(pickField(msg, "content", "ja"), "おはよう");
  assert.equal(pickField({ content: "おはよう" }, "content", "en"), "おはよう");
  assert.equal(pickField({ content: "x", content_en: "" }, "content", "en"), "x");
  assert.equal(pickField(null, "content", "en"), "");
});

test("every department in roster.py has an English label", () => {
  const roster = fs.readFileSync(path.join(UI, "..", "company", "agents", "roster.py"), "utf-8");
  const depts = new Set([...roster.matchAll(/"department":\s*"([^"]+)"/g)].map(m => m[1]));
  assert.ok(depts.size >= 10);
  for (const d of depts) {
    assert.ok(DEPARTMENT_EN[d], `missing English label for department ${d}`);
    assert.ok(!JA.test(DEPARTMENT_EN[d]), `label for ${d} is not English`);
    assert.equal(departmentLabel(d, "ja"), d);
  }
  assert.equal(departmentLabel("経理", "en"), "Finance");
  assert.equal(localeOf("ja"), "ja-JP");
  assert.equal(localeOf("en"), "en-US");
});

// ---- Source scan -------------------------------------------------------------------
// Japanese text in UI code must be the first argument of tr("日本語", "English").
// Lines that only compare against stored Japanese data can opt out with `i18n-ignore`.
function uiSourceFiles() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "api" || e.name === "node_modules") continue;
        walk(p);
      } else if (/\.tsx?$/.test(e.name)) out.push(p);
    }
  };
  for (const d of ["app", "components", "lib"]) walk(path.join(UI, d));
  // Japanese keys of the department map are data, not UI text.
  return out.filter(p => !p.endsWith(path.join("lib", "i18n-core.ts")));
}

function untranslated(file) {
  const src = fs.readFileSync(file, "utf-8");
  const lines = src.split(/\r?\n/);
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const problems = [];
  const isTrJa = (node) => {
    const p = node.parent;
    return p && ts.isCallExpression(p) && ts.isIdentifier(p.expression) && p.expression.text === "tr" && p.arguments[0] === node;
  };
  const visit = (node) => {
    const textNode = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)
      || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
    if (textNode && JA.test(node.text)) {
      let ok = isTrJa(node);
      // a template literal as tr()'s first argument
      if (!ok && (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))) {
        let t = node.parent; while (t && !ts.isTemplateExpression(t)) t = t.parent;
        ok = !!t && isTrJa(t);
      }
      const line = sf.getLineAndCharacterOfPosition(node.getStart()).line;
      if (!ok && !lines[line].includes("i18n-ignore")) problems.push(`${path.relative(UI, file)}:${line + 1}: ${node.text.trim().slice(0, 40)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return problems;
}

test("all Japanese UI text has an English version (tr)", () => {
  const files = uiSourceFiles();
  assert.ok(files.length > 10);
  const problems = files.flatMap(untranslated);
  assert.deepEqual(problems, [], `Untranslated UI text:\n${problems.join("\n")}`);
});

test("every tr() call has a non-empty English string without Japanese", () => {
  const bad = [];
  for (const file of uiSourceFiles()) {
    const src = fs.readFileSync(file, "utf-8");
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "tr") {
        const en = node.arguments[1];
        const where = `${path.relative(UI, file)}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
        if (node.arguments.length !== 2 || !en) bad.push(`${where}: tr() needs (ja, en)`);
        else if ((ts.isStringLiteral(en) || ts.isNoSubstitutionTemplateLiteral(en)) && (!en.text.trim() || JA.test(en.text))) bad.push(`${where}: English text is empty or Japanese`);
        else if (ts.isTemplateExpression(en) && JA.test(en.getText())) bad.push(`${where}: English text contains Japanese`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.deepEqual(bad, [], bad.join("\n"));
});
