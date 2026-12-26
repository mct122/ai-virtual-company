import { describe, it, expect } from "vitest";
import {
  BUBBLE_MAX, EXEC_DOORS, HANDOFF_MS, WALK_END, WALK_START, bubbleFor, bubbleText, bubblesAt, deskPositions,
  easeInOut, execStatus, flattenLines, liveSpeaker, planFlight, pmHasPlan, seatOf, separateBoxes, tagSpot, teamStatus, teamsInPlan, walkProgress,
  MEETING_ROOMS, ROOM_ANGLE, ROOM_SIZE, ROOM_WALL_X, inSideMeeting, roomLabelShift, roomLineAt, roomSeats, roomToWorld,
} from "@/lib/office-3d";
import fs from "node:fs";
import path from "node:path";
import { FINAL_SLOT, PARALLEL_SLOTS, STAGE_START, TOTAL_MS, deriveView } from "@/lib/replay";

const TEXTS = { agenda: "Agenda text", parallel: ["CTO says", "CMO says", "CFO says"], final: "The plan" };
const at = (t: number) => deriveView(t, TEXTS);

describe("layout", () => {
  it("UT-UI-250 puts desks on an ellipse around the board room, first at the front", () => {
    const d = deskPositions(4, 10, 5);
    expect(d).toHaveLength(4);
    expect(d[0]).toEqual({ x: 0, z: 5 });
    for (const p of d) expect((p.x / 10) ** 2 + (p.z / 5) ** 2).toBeCloseTo(1, 2);
    expect(deskPositions(0)).toEqual([]);
  });
  it("UT-UI-251 seats the four executives around the table and gives unknown roles a seat too", () => {
    expect(seatOf("CTO")).toEqual({ x: 3.4, z: 0 });
    expect(seatOf("COO").z).toBeCloseTo(-3.4);
    expect(seatOf("nobody")).toEqual(seatOf("CTO"));
    expect(Object.keys(EXEC_DOORS)).toEqual(["COO", "CTO", "CMO", "CFO"]);
  });
});

describe("walk", () => {
  it("UT-UI-252 walks in during the CEO stage and is seated before the agenda", () => {
    expect(walkProgress(0)).toBe(0);
    expect(walkProgress(WALK_START)).toBe(0);
    expect(walkProgress((WALK_START + WALK_END) / 2)).toBeCloseTo(0.5);
    expect(walkProgress(WALK_END)).toBe(1);
    expect(WALK_END).toBeLessThan(STAGE_START.agenda);
  });
  it("UT-UI-253 eases and clamps", () => {
    expect(easeInOut(-1)).toBe(0);
    expect(easeInOut(0.25)).toBeCloseTo(0.125);
    expect(easeInOut(0.75)).toBeCloseTo(0.875);
    expect(easeInOut(2)).toBe(1);
  });
});

describe("bubbles", () => {
  it("UT-UI-254 shortens long text at a word with an ellipsis, and keeps short text", () => {
    expect(bubbleText("  a\n b  ")).toBe("a b");
    const long = "word ".repeat(60);
    const out = bubbleText(long);
    expect(out.endsWith("…")).toBe(true);
    expect(Array.from(out).length).toBeLessThanOrEqual(BUBBLE_MAX + 1);
    expect(out.slice(0, -1).endsWith("word")).toBe(true);
  });
  it("UT-UI-255 cuts Japanese (no spaces) by code point, never splitting a character", () => {
    const ja = "あ".repeat(200) + "😀";
    expect(Array.from(bubbleText(ja, 10))).toHaveLength(11);
    expect(bubbleText("😀😀😀", 2)).toBe("😀😀…");
  });
  it("UT-UI-256 hides a waiting or non-current card, shows dots while thinking", () => {
    expect(bubbleFor({ phase: "waiting", text: "", progress: 0 }, true).visible).toBe(false);
    expect(bubbleFor({ phase: "done", text: "x", progress: 1 }, false).visible).toBe(false);
    expect(bubbleFor({ phase: "thinking", text: "", progress: 0 }, true)).toEqual({ visible: true, thinking: true, text: "" });
    expect(bubbleFor({ phase: "writing", text: "hel", progress: 0.3 }, true)).toEqual({ visible: true, thinking: false, text: "hel" });
  });
  it("UT-UI-257 follows the replay: COO agenda, then the three in parallel, then the COO plan that stays up", () => {
    expect(Object.values(bubblesAt(at(1000))).some(b => b.visible)).toBe(false);
    const agenda = bubblesAt(at(10000));
    expect(agenda.COO.visible).toBe(true);
    expect(agenda.CTO.visible).toBe(false);
    const parallel = bubblesAt(at(PARALLEL_SLOTS[2].done + 100));
    expect([parallel.CTO, parallel.CMO, parallel.CFO].map(b => b.text)).toEqual(TEXTS.parallel);
    expect(parallel.COO.visible).toBe(false);
    const end = bubblesAt(at(TOTAL_MS));
    expect(end.COO.text).toBe("The plan");
    expect(end.CTO.visible).toBe(false);
  });
  it("UT-UI-258 copes with fewer than three parallel answers", () => {
    const b = bubblesAt(deriveView(20000, { ...TEXTS, parallel: ["only one"] }));
    expect(b.CMO).toEqual({ visible: false, thinking: false, text: "" });
  });
});

describe("plan hand-off and live speaker", () => {
  it("UT-UI-259 flies the plan to the PM after the COO finishes", () => {
    expect(planFlight(FINAL_SLOT.done - 1)).toBeNull();
    expect(planFlight(FINAL_SLOT.done + HANDOFF_MS / 2)).toBeCloseTo(0.5);
    expect(planFlight(TOTAL_MS + 5000)).toBe(1);
    expect(pmHasPlan(FINAL_SLOT.done)).toBe(false);
    expect(pmHasPlan(TOTAL_MS)).toBe(true);
  });
  it("UT-UI-260 names who is speaking", () => {
    expect(liveSpeaker(at(1000))).toBeNull();
    expect(liveSpeaker(at(10000))).toBe("COO");
    expect(liveSpeaker(at(PARALLEL_SLOTS[0].write + 100))).toBe("CTO");
    expect(liveSpeaker(at(STAGE_START.parallel + 100))).toBeNull();
    expect(liveSpeaker(at(FINAL_SLOT.write + 100))).toBe("COO");
  });
});

describe("review fixes", () => {
  it("UT-UI-270 turns list lines into one readable line (bullets, headings, bold), keeping numbers and ・", () => {
    expect(flattenLines("Intro.\n- Standard: a\n* Add-ons: b\n## Note\n**Bold** end")).toBe("Intro. • Standard: a • Add-ons: b Note Bold end");
    expect(flattenLines("Topics.\n1. Scope\n2. Price")).toBe("Topics. 1. Scope 2. Price");
    expect(flattenLines("方針\n・標準\n・オプション")).toBe("方針 ・標準 ・オプション");
    expect(bubbleText("CA$3,500.\n- With maintenance")).toBe("CA$3,500. • With maintenance");
  });
  it("UT-UI-271 nudges overlapping bubbles apart: the upper one moves up, or down when there is no room", () => {
    const box = (left: number, top: number) => ({ left, top, right: left + 200, bottom: top + 80 });
    expect(separateBoxes([box(0, 300), box(500, 300)])).toEqual([0, 0]);
    const [a, b] = separateBoxes([box(0, 300), box(100, 260)], 6);
    expect(a).toBe(0);
    expect(b).toBe(300 - 6 - 340);
    const [c, d] = separateBoxes([box(0, 40), box(50, 20)], 6, 10);
    expect(c).toBe(0);
    expect(20 + d).toBeGreaterThanOrEqual(40 + 80 + 6);
    const three = separateBoxes([box(0, 300), box(60, 290), box(120, 280)], 6);
    const tops = [300, 290, 280].map((t, i) => t + three[i]).sort((x, y) => x - y);
    for (let i = 1; i < 3; i++) expect(tops[i] - tops[i - 1]).toBeGreaterThanOrEqual(86);
  });
  it("UT-UI-272 finds the teams a plan hands work to, by English label or Japanese key, never the PM", () => {
    const depts = [{ id: "PM", label: "PM" }, { id: "開発", label: "Engineering" }, { id: "マーケ", label: "Marketing" }, { id: "法務", label: "Legal" }]; // i18n-ignore: department keys
    expect(teamsInPlan("Assignments: Engineering - template; marketing - case study. PM builds the WBS.", depts)).toEqual(["開発", "マーケ"]); // i18n-ignore: department keys
    expect(teamsInPlan("各部署への指示：開発＝テンプレート化、マーケ＝事例ページ", depts.map(d => ({ ...d, label: d.id })))).toEqual(["開発", "マーケ"]); // i18n-ignore: department keys
    expect(teamsInPlan("", depts)).toEqual([]);
  });
});

describe("status at a glance", () => {
  it("UT-UI-277 an executive is walking in, then talking, thinking or listening", () => {
    const b = (visible: boolean, thinking = false) => ({ visible, thinking, text: "" });
    expect(execStatus(b(true), 0.5)).toBe("walking");
    expect(execStatus(b(true), 1)).toBe("talking");
    expect(execStatus(b(true, true), 1)).toBe("thinking");
    expect(execStatus(b(false), 1)).toBe("listening");
    expect(execStatus(undefined, 1)).toBe("listening");
  });

  it("UT-UI-278 a team is working once the plan reaches it: the PM when lit, the named teams when the replay ends", () => {
    expect(teamStatus("PM", false, false, [])).toBe("atDesk");
    expect(teamStatus("PM", true, false, [])).toBe("working");
    expect(teamStatus("開発", false, false, ["開発"])).toBe("atDesk"); // i18n-ignore: department key
    expect(teamStatus("開発", true, true, ["開発"])).toBe("working"); // i18n-ignore: department key
    expect(teamStatus("法務", true, true, ["開発"])).toBe("atDesk"); // i18n-ignore: department keys
  });
});

describe("team tags", () => {
  it("UT-UI-279 puts a team's tag on the camera side of its desk, whichever way the office is turned", () => {
    const at = tagSpot({ x: 4, z: -2 }, 0, 2);
    expect(at.x).toBeCloseTo(6);
    expect(at.z).toBeCloseTo(-2);
    const turned = tagSpot({ x: 4, z: -2 }, Math.PI / 2, 2);
    expect(turned.x).toBeCloseTo(4);
    expect(turned.z).toBeCloseTo(0);
  });
});

describe("other meeting rooms", () => {
  const roster = [...fs.readFileSync(path.resolve(process.cwd(), "../company/agents/roster.py"), "utf-8").matchAll(/^ {4}"([A-Za-z]+)": \{/gm)].map(m => m[1]);

  it("UT-UI-280 three glass rooms beside the open office, each with roster staff who say their own lines in Japanese and English", () => {
    expect(roster.length).toBe(21);
    expect(MEETING_ROOMS).toHaveLength(3);
    const everyone = MEETING_ROOMS.flatMap(r => r.people);
    expect(new Set(everyone).size).toBe(everyone.length);
    for (const r of MEETING_ROOMS) {
      expect(r.title && r.title_en).toBeTruthy();
      expect(r.people.length).toBeGreaterThanOrEqual(2);
      for (const who of r.people) expect(roster).toContain(who);
      expect(r.lines.length).toBeGreaterThanOrEqual(3);
      for (const l of r.lines) {
        expect(r.people).toContain(l.who);
        expect(l.text.length).toBeGreaterThan(5);
        expect(l.text_en).toMatch(/^[\x20-\x7e]+$/);
      }
      // The whole room stands beyond the office wall, and rooms do not overlap.
      expect(r.x - ROOM_SIZE.d / 2).toBeGreaterThan(ROOM_WALL_X);
    }
    const zs = MEETING_ROOMS.map(r => r.z).sort((a, b) => a - b);
    for (let i = 1; i < zs.length; i++) expect(zs[i] - zs[i - 1]).toBeGreaterThanOrEqual(ROOM_SIZE.w);
    // The PM and the board stay out of side meetings: the plan still reaches the PM desk.
    expect(inSideMeeting().has("Morgan")).toBe(false);
    expect(inSideMeeting().has("Alex")).toBe(true);
  });

  it("UT-UI-281 a side meeting moves through its lines and loops", () => {
    const room = { lines: [{ who: "A", text: "1", text_en: "1" }, { who: "B", text: "2", text_en: "2" }] };
    expect(roomLineAt(room, 0)?.who).toBe("A");
    expect(roomLineAt(room, 1)?.who).toBe("B");
    expect(roomLineAt(room, 2)?.who).toBe("A");
    expect(roomLineAt(room, -1)?.who).toBe("B");
    expect(roomLineAt({ lines: [] }, 3)).toBeNull();
  });

  it("UT-UI-282 seats people round the table inside the room, turned with the room", () => {
    const flat = roomToWorld({ x: 10, z: 0 }, { x: 1, z: 2 }, 0);
    expect(flat).toEqual({ x: 11, z: 2 });
    const turned = roomToWorld({ x: 10, z: 0 }, { x: 1, z: 2 }, ROOM_ANGLE);
    expect(turned.x).toBeCloseTo(12);
    expect(turned.z).toBeCloseTo(-1);
    for (const r of MEETING_ROOMS) {
      const seats = roomSeats(r, r.people.length);
      expect(seats).toHaveLength(r.people.length);
      expect(new Set(seats.map(p => `${p.x},${p.z}`)).size).toBe(seats.length);
      for (const p of seats) {
        expect(Math.abs(p.x - r.x)).toBeLessThan(ROOM_SIZE.d / 2);
        expect(Math.abs(p.z - r.z)).toBeLessThan(ROOM_SIZE.w / 2);
      }
    }
  });

  it("UT-UI-286 a room's name goes above the name tags in that room and stays inside the stage", () => {
    const stage = { left: 0, top: 0, right: 600, bottom: 400 };
    // Clear of everything: stays put.
    expect(roomLabelShift({ left: 100, top: 100, right: 200, bottom: 130 }, [{ left: 300, top: 100, right: 360, bottom: 120 }], stage)).toMatchObject({ dx: 0, dy: 0 });
    // Over a name tag: moves up past it, the tag stays.
    expect(roomLabelShift({ left: 100, top: 100, right: 200, bottom: 130 }, [{ left: 150, top: 120, right: 210, bottom: 140 }], stage)).toMatchObject({ dx: 0, dy: -12 });
    // Two stacked tags: clears both.
    const { dy } = roomLabelShift({ left: 100, top: 100, right: 200, bottom: 130 }, [{ left: 150, top: 120, right: 210, bottom: 140 }, { left: 120, top: 96, right: 180, bottom: 116 }], stage);
    expect(130 + dy).toBeLessThanOrEqual(94);
    // Poking out on the right: slid back inside.
    expect(roomLabelShift({ left: 550, top: 10, right: 650, bottom: 40 }, [], stage)).toMatchObject({ dx: -52, dy: 0 });
  });

  it("UT-UI-287 a room's name dodges another room's tags and names without leaving its room, and says when the stage is too tight", () => {
    const stage = { left: 0, top: 0, right: 600, bottom: 400 };
    const label = { left: 400, top: 200, right: 500, bottom: 230 };
    // A neighbour's tag under the name: slides left at the same height when that is the shortest way out.
    expect(roomLabelShift(label, [], stage, 2, [{ left: 480, top: 196, right: 540, bottom: 240 }])).toMatchObject({ dx: -22, dy: 0, crowded: false });
    // A room name already placed above its own tags, and too wide to slide past: goes below its own tags instead.
    const own = [{ left: 420, top: 220, right: 480, bottom: 240 }];
    expect(roomLabelShift(label, own, stage, 2, [{ left: 380, top: 180, right: 520, bottom: 210 }])).toMatchObject({ dx: 0, dy: 42, crowded: true });
    // Nowhere clear: stays where it covers the least, never past the edges of the stage.
    expect(roomLabelShift({ left: 10, top: 10, right: 110, bottom: 40 }, [], stage, 2, [{ left: 0, top: 0, right: 200, bottom: 400 }])).toMatchObject({ dx: 0, dy: 0, crowded: true });
  });

  it("UT-UI-288 the board room's name steps just above or below a desk name it sits on, else says there is no spot", () => {
    const stage = { left: 0, top: 0, right: 600, bottom: 400 };
    const label = { left: 200, top: 200, right: 300, bottom: 220 };
    // A wide desk name under it, no way round sideways: just above it.
    expect(roomLabelShift(label, [], stage, 2, [{ left: 50, top: 210, right: 450, bottom: 230 }])).toMatchObject({ dx: 0, dy: -12, crowded: false });
    // Boxed in above and below too: no spot.
    const walls = [{ left: 50, top: 150, right: 450, bottom: 250 }];
    expect(roomLabelShift(label, [], stage, 2, walls).crowded).toBe(true);
  });
});
