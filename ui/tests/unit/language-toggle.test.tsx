// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LanguageToggle } from "@/components/language-toggle";

beforeEach(() => localStorage.clear());

describe("LanguageToggle", () => {
  it("UT-UI-031 renders a labelled radiogroup with EN and 日本語 radios", () => {
    render(<LanguageToggle />);
    const group = screen.getByRole("radiogroup", { name: "Language" });
    expect(group).toHaveAttribute("data-testid", "language-toggle");
    const radios = screen.getAllByRole("radio");
    expect(radios.map(r => r.textContent)).toEqual(["EN", "日本語"]);
    expect(radios.map(r => r.getAttribute("data-lang"))).toEqual(["en", "ja"]);
  });

  it("UT-UI-032 marks EN as checked by default", () => {
    render(<LanguageToggle />);
    expect(screen.getByRole("radio", { name: "EN" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "日本語" })).toHaveAttribute("aria-checked", "false");
  });

  it("UT-UI-033 click flips aria-checked and stores the choice", async () => {
    const user = userEvent.setup();
    render(<LanguageToggle />);
    await user.click(screen.getByRole("radio", { name: "日本語" }));
    expect(screen.getByRole("radio", { name: "日本語" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "EN" })).toHaveAttribute("aria-checked", "false");
    expect(localStorage.getItem("vc_lang")).toBe("ja");
    await user.click(screen.getByRole("radio", { name: "EN" }));
    expect(localStorage.getItem("vc_lang")).toBe("en");
  });

  it("UT-UI-034 is operable from the keyboard (Tab + Enter / Space)", async () => {
    const user = userEvent.setup();
    render(<LanguageToggle />);
    await user.tab();
    expect(screen.getByRole("radio", { name: "EN" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("radio", { name: "日本語" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("radio", { name: "日本語" })).toHaveAttribute("aria-checked", "true");
    await user.tab({ shift: true });
    await user.keyboard(" ");
    expect(screen.getByRole("radio", { name: "EN" })).toHaveAttribute("aria-checked", "true");
  });

  it("UT-UI-035 two toggles on the page stay in sync", async () => {
    const user = userEvent.setup();
    render(<><LanguageToggle /><LanguageToggle /></>);
    await user.click(screen.getAllByRole("radio", { name: "日本語" })[0]);
    for (const r of screen.getAllByRole("radio", { name: "日本語" })) expect(r).toHaveAttribute("aria-checked", "true");
  });

  it("UT-UI-036 uses type=button so it never submits a surrounding form", () => {
    render(<LanguageToggle />);
    for (const r of screen.getAllByRole("radio")) expect(r).toHaveAttribute("type", "button");
  });

  it("UT-UI-285 one filled pill sits under the chosen option and moves to the new choice", async () => {
    const user = userEvent.setup();
    // jsdom has no layout: give the two buttons a place and a width.
    const left = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetLeft")!;
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")!;
    Object.defineProperty(HTMLElement.prototype, "offsetLeft", { configurable: true, get() { return this.dataset.lang === "ja" ? 40 : 2; } });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get() { return this.dataset.lang === "ja" ? 50 : 30; } });
    try {
      render(<LanguageToggle />);
      const pill = screen.getByTestId("language-pill");
      expect(pill).toHaveAttribute("aria-hidden", "true");
      expect(pill.style.transform).toBe("translateX(2px)");
      expect(pill.style.width).toBe("30px");
      expect(screen.getByRole("radio", { name: "EN" }).className).not.toMatch(/bg-neon/);
      await user.click(screen.getByRole("radio", { name: "日本語" }));
      expect(pill.style.transform).toBe("translateX(40px)");
      expect(pill.style.width).toBe("50px");
      expect(pill.className).toMatch(/motion-reduce:transition-none/);
    } finally {
      Object.defineProperty(HTMLElement.prototype, "offsetLeft", left);
      Object.defineProperty(HTMLElement.prototype, "offsetWidth", width);
    }
  });
});
