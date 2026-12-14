import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { enSiblingPath, isEnSibling, readEnSibling } from "@/lib/en-sibling";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "vc-en-"));
  fs.writeFileSync(path.join(dir, "brief.md"), "# 概要", "utf-8");
  fs.writeFileSync(path.join(dir, "brief.en.md"), "# Overview", "utf-8");
  fs.writeFileSync(path.join(dir, "tasks.md"), "- [ ] 作業", "utf-8");
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("en-sibling", () => {
  it("UT-UI-070 isEnSibling recognises .en.<ext> names only", () => {
    expect(isEnSibling("brief.en.md")).toBe(true);
    expect(isEnSibling("x.EN.TXT")).toBe(true);
    expect(isEnSibling("brief.md")).toBe(false);
    expect(isEnSibling("en.md")).toBe(false);
    expect(isEnSibling("brief.en")).toBe(false);
  });

  it("UT-UI-071 enSiblingPath inserts .en before the extension", () => {
    expect(enSiblingPath(path.join("a", "brief.md"))).toBe(path.join("a", "brief.en.md"));
    expect(enSiblingPath("x.txt")).toBe("x.en.txt");
    expect(enSiblingPath("noext")).toBe("noext.en");
  });

  it("UT-UI-072 readEnSibling returns the English file content", () => {
    expect(readEnSibling(path.join(dir, "brief.md"))).toBe("# Overview");
  });

  it("UT-UI-073 readEnSibling returns undefined when there is no sibling", () => {
    expect(readEnSibling(path.join(dir, "tasks.md"))).toBeUndefined();
    expect(readEnSibling(path.join(dir, "missing.md"))).toBeUndefined();
  });
});
