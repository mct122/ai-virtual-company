// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Avatar, initials } from "@/components/avatar";

describe("initials", () => {
  it("uses the first two letters of a single name", () => expect(initials("Morgan")).toBe("MO"));
  it("uses the first letters of two words", () => expect(initials("Seiichi Tanaka (COO)")).toBe("ST"));
  it("ignores a Japanese title in brackets", () => expect(initials("Kai（インフラリード）")).toBe("KA"));
  it("falls back to ?", () => expect(initials(undefined)).toBe("?"));
});

describe("Avatar", () => {
  it("renders initials hidden from screen readers", () => {
    const { container } = render(<Avatar name="Sam" />);
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("SA")).toBeInTheDocument();
  });
});
