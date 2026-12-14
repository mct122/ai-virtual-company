import { describe, it, expect } from "vitest";
import { cn } from "@/lib/utils";

describe("cn", () => {
  it("UT-UI-110 joins classes, drops falsy values and lets later Tailwind classes win", () => {
    expect(cn("a", false && "b", undefined, "c")).toBe("a c");
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
  });
});
