// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { setLang } from "@/lib/i18n";

vi.mock("next/navigation", () => ({ usePathname: () => "/missing/page" }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import { apiError } from "@/components/api-error";
import { SkipLinkLabel } from "@/components/skip-link";
import { NotFoundContent } from "@/components/not-found-content";

beforeEach(() => localStorage.clear());
const tr = (ja: string, en: string) => { void ja; return en; };
const trJa = (ja: string, _en: string) => { void _en; return ja; };

describe("apiError", () => {
  it("UT-UI-111 replaces the bilingual demo refusal with one language", () => {
    expect(apiError({ demo: true, error: "Demo / デモ" }, tr, "fb")).toBe("Read-only demo: this change was not saved.");
    expect(apiError({ demo: true }, trJa, "fb")).toMatch(/^デモモード/);
  });
  it("UT-UI-112 uses the server error string or the fallback", () => {
    expect(apiError({ error: "名前は必須です" }, tr, "fb")).toBe("名前は必須です");
    for (const d of [{ error: "" }, { error: 3 }, null, "x", undefined]) expect(apiError(d, tr, "fb")).toBe("fb");
  });
});

describe("SkipLinkLabel / NotFoundContent", () => {
  it("UT-UI-113 skip link text follows the language", () => {
    render(<SkipLinkLabel />);
    expect(screen.getByText("Skip to content")).toBeInTheDocument();
    act(() => setLang("ja"));
    expect(screen.getByText("本文へスキップ")).toBeInTheDocument();
  });
  it("UT-UI-114 404 content shows the path and links back to #general and the roster", () => {
    render(<NotFoundContent />);
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByText("/missing/page")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to #general" })).toHaveAttribute("href", "/channels/general");
    expect(screen.getByRole("link", { name: "View the roster" })).toHaveAttribute("href", "/roster");
  });
});
