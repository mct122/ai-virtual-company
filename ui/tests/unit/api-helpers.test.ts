import { describe, it, expect } from "vitest";
import { badRequest, isSafeSegment, isStringArray, readJsonObject } from "@/lib/api";

const req = (body: string) => new Request("http://localhost/api/x", { method: "POST", body });

describe("lib/api helpers", () => {
  it.each(["general", "maple-bakery", "Morgan", "project_1", "営業", "a.b"])(
    "UT-UI-080 isSafeSegment accepts %s", v => expect(isSafeSegment(v)).toBe(true));

  it.each(["", "..", ".", "../../etc", "a/b", "a\\b", "..\\x", ".hidden", "C:", "a\u0000b", "x".repeat(101), 1, null, undefined])(
    "UT-UI-081 isSafeSegment rejects %j", v => expect(isSafeSegment(v)).toBe(false));

  it("UT-UI-082 isStringArray", () => {
    expect(isStringArray([])).toBe(true);
    expect(isStringArray(["a", "b"])).toBe(true);
    expect(isStringArray(["a", 1])).toBe(false);
    expect(isStringArray("a")).toBe(false);
  });

  it("UT-UI-083 readJsonObject parses objects and returns null for bad JSON, arrays and primitives", async () => {
    expect(await readJsonObject(req('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJsonObject(req("{not json"))).toBeNull();
    expect(await readJsonObject(req("[1,2]"))).toBeNull();
    expect(await readJsonObject(req("null"))).toBeNull();
    expect(await readJsonObject(req('"x"'))).toBeNull();
    expect(await readJsonObject(req(""))).toBeNull();
  });

  it("UT-UI-084 badRequest returns 400 with ok:false", async () => {
    const res = badRequest("nope");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, error: "nope" });
  });
});
