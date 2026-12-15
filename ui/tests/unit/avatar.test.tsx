// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Avatar, initials } from "@/components/avatar";

describe("initials", () => {
  it("UT-UI-045 uses the first two letters of a single name", () => expect(initials("Morgan")).toBe("MO"));
  it("UT-UI-046 uses the first letters of two words", () => expect(initials("Graham Whitaker (COO)")).toBe("GW"));
  it("UT-UI-047 ignores a Japanese title in brackets and splits on _ and -", () => {
    expect(initials("Kai（インフラリード）")).toBe("KA");
    expect(initials("data_bot")).toBe("DB");
    expect(initials("mary-jane")).toBe("MJ");
  });
  it("UT-UI-048 falls back to ? for missing names", () => {
    expect(initials(undefined)).toBe("?");
    expect(initials("")).toBe("?");
  });
});

describe("Avatar", () => {
  it("UT-UI-049 renders initials hidden from screen readers, with size and highlight classes", () => {
    const { container, rerender } = render(<Avatar name="Sam" />);
    const el = container.firstChild as HTMLElement;
    expect(el).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("SA")).toBeInTheDocument();
    expect(el.className).toContain("w-9");
    expect(el.className).toContain("bg-raised");
    rerender(<Avatar name="Sam" size="lg" highlight className="extra" />);
    const el2 = container.firstChild as HTMLElement;
    expect(el2.className).toContain("w-12");
    expect(el2.className).toContain("bg-neon");
    expect(el2.className).toContain("extra");
  });
});
