import { describe, it, expect, afterEach } from "vitest";
import { DEMO_NOTICE, demoGuard, isDemoMode } from "@/lib/demo";

const original = process.env.DEMO_MODE;
afterEach(() => {
  if (original === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = original;
});

describe("lib/demo", () => {
  it("UT-UI-075 isDemoMode is true only for DEMO_MODE=true", () => {
    process.env.DEMO_MODE = "true";
    expect(isDemoMode()).toBe(true);
    for (const v of ["false", "1", "TRUE", ""]) {
      process.env.DEMO_MODE = v;
      expect(isDemoMode()).toBe(false);
    }
    delete process.env.DEMO_MODE;
    expect(isDemoMode()).toBe(false);
  });

  it("UT-UI-076 demoGuard returns null outside demo mode", () => {
    delete process.env.DEMO_MODE;
    expect(demoGuard()).toBeNull();
  });

  it("UT-UI-077 demoGuard returns 403 with the bilingual notice in demo mode", async () => {
    process.env.DEMO_MODE = "true";
    const res = demoGuard();
    expect(res?.status).toBe(403);
    expect(await res!.json()).toEqual({ ok: false, demo: true, error: DEMO_NOTICE });
  });

  it("UT-UI-078 the notice is bilingual (English and Japanese)", () => {
    expect(DEMO_NOTICE).toMatch(/Demo mode/);
    expect(DEMO_NOTICE).toMatch(/デモモード/);
  });
});
