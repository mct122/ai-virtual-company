/**
 * 3D board-room view: the pure, framework-free part.
 *
 * The scene (components/office-3d/office-scene.ts) draws what this module decides, so the rules
 * are testable without WebGL: where each department desk and executive stands, how far the
 * executives have walked at time `t`, what each speech bubble says, and when the plan reaches
 * the PM desk. Times use the replay timeline in lib/replay.ts, so the 3D view and the card
 * replay always agree.
 */
import ROOM_DATA from "@/lib/office-rooms.json";
import { FINAL_SLOT, PARALLEL_ROLES, STAGE_START, TOTAL_MS, type CardView, type ReplayView } from "@/lib/replay";

export type Point = { x: number; z: number };

/** Executives at the board-room table, in seat order around it (angle in radians). */
export const EXEC_SEATS: Record<string, number> = { COO: -Math.PI / 2, CTO: 0, CMO: Math.PI / 2, CFO: Math.PI };
export const EXEC_ROLES = ["COO", ...PARALLEL_ROLES] as const;
/** Where each executive enters the floor from. */
export const EXEC_DOORS: Record<string, Point> = { COO: { x: -20, z: 12 }, CTO: { x: 20, z: 12 }, CMO: { x: 20, z: -12 }, CFO: { x: -20, z: -12 } };
export const SEAT_RADIUS = 3.4;

/** Department desks sit on an ellipse around the board room, first one at the front. */
export function deskPositions(count: number, rx = 14.5, rz = 10): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / Math.max(1, count)) * Math.PI * 2 + Math.PI / 2;
    return { x: round(Math.cos(a) * rx), z: round(Math.sin(a) * rz) };
  });
}

export function seatOf(role: string): Point {
  const a = EXEC_SEATS[role] ?? 0;
  return { x: round(Math.cos(a) * SEAT_RADIUS), z: round(Math.sin(a) * SEAT_RADIUS) };
}

/** The executives walk in while the CEO hands over the instruction (stage "ceo"): 0 → 1. */
export const WALK_START = 500;
export const WALK_END = STAGE_START.agenda - 500;
export function walkProgress(t: number): number {
  if (t <= WALK_START) return 0;
  if (t >= WALK_END) return 1;
  return easeInOut((t - WALK_START) / (WALK_END - WALK_START));
}

export function easeInOut(x: number): number {
  const v = Math.min(1, Math.max(0, x));
  return v < 0.5 ? 2 * v * v : 1 - (-2 * v + 2) ** 2 / 2;
}

/** Longest bubble text, in characters; the full text stays in the card replay and the transcript. */
export const BUBBLE_MAX = 140;
/** Three bubbles share the board room in the parallel stage, so each one is shorter. */
export const PARALLEL_BUBBLE_MAX = 100;

/**
 * Markdown-ish lines as one readable line: "- item" / "* item" bullets become "• item", heading marks and
 * bold markers go, numbered items ("1. …") and Japanese "・" bullets stay as they read well inline.
 */
export function flattenLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map(line => line.trim().replace(/^#{1,6}\s+/, "").replace(/^[-*•]\s+/, "• ").replace(/\*\*|__/g, ""))
    .filter(Boolean)
    .join(" ");
}

/** Bubble text: one line, cut at a word (or anywhere for Japanese) with an ellipsis. Code points, never split. */
export function bubbleText(text: string, max = BUBBLE_MAX): string {
  const flat = flattenLines(text).replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  if (chars.length <= max) return flat;
  const cut = chars.slice(0, max).join("");
  const atSpace = cut.lastIndexOf(" ");
  const head = (atSpace > max * 0.6 ? cut.slice(0, atSpace) : cut).replace(/[\s•・]+$/u, "");
  return `${head}…`;
}

export type BubbleState = { visible: boolean; thinking: boolean; text: string };

/** One executive's bubble from the card the replay shows for them. A bubble stays up only while it is current. */
export function bubbleFor(card: CardView, current: boolean, max = BUBBLE_MAX): BubbleState {
  if (!current || card.phase === "waiting") return { visible: false, thinking: false, text: "" };
  if (card.phase === "thinking") return { visible: true, thinking: true, text: "" };
  return { visible: true, thinking: false, text: bubbleText(card.text, max) };
}

/**
 * Every executive's bubble at time `t`. The COO speaks twice (agenda, then the plan) from one bubble;
 * the CTO, CMO and CFO speak at the same time during the parallel stage. Once the replay is over the
 * COO's plan stays up.
 */
export function bubblesAt(view: ReplayView): Record<string, BubbleState> {
  const stage = view.stageIndex; // 0 ceo, 1 agenda, 2 parallel, 3 final, 4 finished
  const out: Record<string, BubbleState> = {
    COO: stage >= 3 ? bubbleFor(view.final, true) : bubbleFor(view.agenda, stage === 1),
  };
  PARALLEL_ROLES.forEach((role, i) => {
    const card = view.parallel[i];
    out[role] = card ? bubbleFor(card, stage === 2, PARALLEL_BUBBLE_MAX) : { visible: false, thinking: false, text: "" };
  });
  return out;
}

/** The plan token flies from the table to the PM desk at the end of the COO's plan: 0 → 1, null before. */
export const HANDOFF_MS = 1600;
export function planFlight(t: number): number | null {
  const start = FINAL_SLOT.done;
  if (t < start) return null;
  return Math.min(1, (t - start) / HANDOFF_MS);
}

/** True once the PM has the plan (the desk lights up). */
export function pmHasPlan(t: number): boolean {
  return t >= Math.min(TOTAL_MS, FINAL_SLOT.done + HANDOFF_MS);
}

/** The speaker the live text line announces at time `t` (the role whose bubble is writing, else null). */
export function liveSpeaker(view: ReplayView): string | null {
  if (view.stageIndex === 1 && view.agenda.phase !== "waiting") return "COO";
  if (view.stageIndex >= 3 && view.final.phase !== "waiting") return "COO";
  if (view.stageIndex === 2) {
    const i = view.parallel.findIndex(c => c.phase === "writing");
    return i >= 0 ? PARALLEL_ROLES[i] : null;
  }
  return null;
}

export type Box = { left: number; top: number; right: number; bottom: number };

/**
 * Vertical nudges (px, negative = up) that keep speech bubbles from overlapping on screen. Boxes are the
 * bubbles' own positions without any nudge; the lower bubble of an overlapping pair stays and the upper one
 * moves up, unless that would leave the stage (minTop), in which case the lower one moves down instead.
 */
export function separateBoxes(boxes: Box[], gap = 6, minTop = 0): number[] {
  const order = boxes.map((b, i) => i).sort((a, b) => boxes[b].bottom - boxes[a].bottom);
  const offsets = boxes.map(() => 0);
  const placed: Box[] = [];
  for (const i of order) {
    const b = boxes[i];
    let dy = 0;
    for (let pass = 0; pass < boxes.length; pass++) {
      const hit = placed.find(p => b.left < p.right + gap && b.right > p.left - gap && b.top + dy < p.bottom + gap && b.bottom + dy > p.top - gap);
      if (!hit) break;
      dy = hit.top - gap - b.bottom;
    }
    if (b.top + dy < minTop && dy < 0) {
      // No room above: drop below everything it overlaps instead.
      dy = 0;
      for (const p of placed) if (b.left < p.right + gap && b.right > p.left - gap) dy = Math.max(dy, p.bottom + gap - b.top);
    }
    offsets[i] = Math.round(dy);
    placed.push({ left: b.left, right: b.right, top: b.top + dy, bottom: b.bottom + dy });
  }
  return offsets;
}

/**
 * How far (px) to move a meeting room's name label so it clears the name tags of the people in that
 * room (it goes up past them) and stays inside the stage sideways. If it then sits on `others` (another room's
 * tags, a desk name, a room name already placed) it takes the spot above or below its own tags, slid sideways by
 * at most its own width, that covers the least; `crowded` says no clear spot above its own tags was found.
 * The people's tags are not moved here.
 */
export function roomLabelShift(label: Box, names: Box[], stage: Box, gap = 2, others: Box[] = []): { dx: number; dy: number; crowded: boolean } {
  let dx = 0;
  if (label.right > stage.right - gap) dx = stage.right - gap - label.right;
  if (label.left + dx < stage.left + gap) dx = stage.left + gap - label.left;
  const l = label.left + dx, r = label.right + dx;
  let dy = 0;
  for (let pass = 0; pass <= names.length; pass++) {
    const hit = names.find(n => l < n.right + gap && r > n.left - gap && label.top + dy < n.bottom + gap && label.bottom + dy > n.top - gap);
    if (!hit) break;
    dy = hit.top - gap - label.bottom;
  }
  if (!others.length) return { dx: Math.round(dx), dy: Math.round(dy), crowded: false };
  // Another room's tags, a desk name or a room name placed before may still be under it. Try above and below its
  // own tags, each as is or slid sideways by up to its own width (any further and it leaves its room behind), and
  // keep the spot that covers the least, preferring the shortest move.
  const all = [...names, ...others];
  const w = label.right - label.left;
  const ownBottom = Math.max(...names.filter(n => l < n.right + gap && r > n.left - gap).map(n => n.bottom), -Infinity);
  const ys = [dy];
  if (ownBottom > -Infinity) ys.push(ownBottom + gap - label.top);
  else {
    // No tags of its own (the board room): also try just above or below whatever it sits on, within twice its height.
    const h = label.bottom - label.top;
    const first = all.find(n => l < n.right + gap && r > n.left - gap && label.top < n.bottom + gap && label.bottom > n.top - gap);
    if (first) for (const y of [first.top - gap - label.bottom, first.bottom + gap - label.top]) if (Math.abs(y) <= 2 * h) ys.push(y);
  }
  const cover = (x: number, y: number) => all.reduce((a, n) => {
    const ow = Math.min(label.right + x, n.right + gap) - Math.max(label.left + x, n.left - gap);
    const oh = Math.min(label.bottom + y, n.bottom + gap) - Math.max(label.top + y, n.top - gap);
    return ow > 0 && oh > 0 ? a + ow * oh : a;
  }, 0);
  let best = { dx, dy, c: cover(dx, dy) };
  const hitAt = (x: number, y: number) => all.find(n => label.left + x < n.right + gap && label.right + x > n.left - gap && label.top + y < n.bottom + gap && label.bottom + y > n.top - gap);
  for (const y of ys) {
    if (label.bottom + y > stage.bottom - gap || label.top + y < stage.top + gap) continue;
    for (const side of [-1, 1]) {
      let x = dx;
      for (let pass = 0; pass <= all.length; pass++) {
        const c = cover(x, y);
        if (c < best.c || (c === best.c && Math.abs(x) + Math.abs(y) < Math.abs(best.dx) + Math.abs(best.dy))) best = { dx: x, dy: y, c };
        const hit = c ? hitAt(x, y) : undefined;
        if (!hit) break;
        // Past the tag it sits on, to the left or (while the stage allows) to the right.
        const next = side < 0 ? Math.max(stage.left + gap - label.left, hit.left - gap - label.right) : Math.min(stage.right - gap - label.right, hit.right + gap - label.left);
        if (side < 0 ? next >= x : next <= x) break;
        if (Math.abs(next - dx) > w) break;
        x = next;
      }
    }
  }
  // Crowded: no clear spot above its own tags, so the stage is too small to name everyone in the rooms.
  return { dx: Math.round(best.dx), dy: Math.round(best.dy), crowded: best.c > 0 || (names.length > 0 && best.dy > dy) };
}

/**
 * Departments the final plan hands work to, in the order of the desks: a desk counts when its label (or,
 * for Japanese text, its department key) appears in the plan text.
 */
export function teamsInPlan(text: string, depts: { id: string; label: string }[]): string[] {
  const lower = text.toLowerCase();
  return depts.filter(d => d.id !== "PM" && (lower.includes(d.label.toLowerCase()) || text.includes(d.id))).map(d => d.id);
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** What an executive is doing, shown as a dot on their name tag and in the speaker strip. */
export type ExecStatus = "walking" | "talking" | "thinking" | "listening";
/** What a team is doing: at its desk, or working on the plan it got. */
export type TeamStatus = "atDesk" | "working";

/** An executive's status at time `t`: walking in, then talking / thinking while their line is up, else listening. */
export function execStatus(bubble: BubbleState | undefined, walk: number): ExecStatus {
  if (walk < 1) return "walking";
  if (bubble?.visible) return bubble.thinking ? "thinking" : "talking";
  return "listening";
}

/** A team's status: working once the plan reached it (the PM when it holds the plan, the named teams after the hand-off). */
export function teamStatus(id: string, pmLit: boolean, finished: boolean, teams: string[]): TeamStatus {
  if (id === "PM") return pmLit ? "working" : "atDesk";
  return finished && teams.includes(id) ? "working" : "atDesk";
}

/** Where a team's tag goes: `dist` from the team's centre towards the camera (orbit `angle`), so on screen it sits below the people. */
export function tagSpot(centre: { x: number; z: number }, angle: number, dist: number): { x: number; z: number } {
  return { x: centre.x + Math.cos(angle) * dist, z: centre.z + Math.sin(angle) * dist };
}

// ---- Other meeting rooms -------------------------------------------------------------------
// A real office runs more than one meeting at a time: while the board meets, staff meet in the
// glass rooms along the right-hand wall. The rooms, who is in them and what they say are fictional demo
// data (lib/office-rooms.json, Japanese with English in `*_en` fields).

export type RoomLine = { who: string; text: string; text_en: string };
export type MeetingRoom = { id: string; x: number; z: number; title: string; title_en: string; people: string[]; lines: RoomLine[] };
export const MEETING_ROOMS: MeetingRoom[] = ROOM_DATA.rooms;
/** Inside size of a glass meeting room: `w` along its front glass, `d` from the front glass to the back wall. */
export const ROOM_SIZE = { w: 10, d: 8.4 };
/** The rooms stand in a row along the right-hand (+x) wall of the open office, doors facing the office. */
export const ROOM_WALL_X = 23;
/** Turn of every room (radians about the vertical): its back wall faces +x. */
export const ROOM_ANGLE = Math.PI / 2;
/** How long each line of a side meeting stays up. */
export const ROOM_LINE_MS = 4500;

/** The line a side meeting is on after `tick` turns (it loops). */
export function roomLineAt(room: Pick<MeetingRoom, "lines">, tick: number): RoomLine | null {
  if (!room.lines.length) return null;
  const n = room.lines.length;
  return room.lines[((Math.floor(tick) % n) + n) % n];
}

/** A point given in a room's own frame (x along the glass, z towards the back wall) on the floor plan. */
export function roomToWorld(room: Pick<MeetingRoom, "x" | "z">, local: Point, angle = ROOM_ANGLE): Point {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: round(room.x + local.x * c + local.z * s), z: round(room.z - local.x * s + local.z * c) };
}

/** Seats round a room's table: people share the two long sides, alternating, from the left. */
export function roomSeats(room: Pick<MeetingRoom, "x" | "z">, count: number, angle = ROOM_ANGLE): Point[] {
  const perSide = Math.ceil(count / 2);
  return Array.from({ length: count }, (_, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    const k = Math.floor(i / 2);
    return roomToWorld(room, { x: (k - (perSide - 1) / 2) * 2.2, z: side * 1.9 }, angle);
  });
}

/** Staff who are in a side meeting (their desk seat stays empty). */
export function inSideMeeting(rooms: Pick<MeetingRoom, "people">[] = MEETING_ROOMS): Set<string> {
  return new Set(rooms.flatMap(r => r.people));
}
