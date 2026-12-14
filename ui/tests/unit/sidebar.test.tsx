// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/inbox" }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import { Sidebar } from "@/components/sidebar";

describe("Sidebar", () => {
  it("UT-UI-103 lists the six sections and highlights the current one", () => {
    render(<Sidebar />);
    const links = screen.getAllByRole("link");
    expect(links.map(l => l.getAttribute("href"))).toEqual(["/", "/inbox", "/projects", "/chat", "/roster", "/escalations"]);
    expect(screen.getByRole("link", { name: /Inbox/ }).className).toContain("text-neon");
    expect(screen.getByRole("link", { name: /Dashboard/ }).className).not.toContain("border-neon");
  });
});
