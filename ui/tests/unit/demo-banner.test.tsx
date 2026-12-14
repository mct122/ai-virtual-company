// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DemoBadge, DemoWriteNotice } from "@/components/demo-banner";
import { setLang } from "@/lib/i18n";

beforeEach(() => localStorage.clear());

describe("DemoBadge", () => {
  it("UT-UI-040 renders nothing when demo mode is off", () => {
    const { container } = render(<DemoBadge enabled={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("UT-UI-041 shows a small Demo badge with the details in its tooltip and for screen readers", () => {
    render(<DemoBadge enabled />);
    const badge = screen.getByTestId("demo-badge");
    expect(badge).toHaveTextContent(/^Demo: read-only, fictional data, no AI calls$/);
    expect(badge).toHaveAttribute("title", "read-only, fictional data, no AI calls");
  });

  it("UT-UI-042 switches to Japanese with the language", () => {
    render(<DemoBadge enabled />);
    act(() => setLang("ja"));
    expect(screen.getByTestId("demo-badge")).toHaveTextContent(/^デモ: 読み取り専用・架空のデータ・AI の呼び出しなし$/);
    expect(screen.queryByText(/Demo/)).not.toBeInTheDocument();
  });
});

describe("DemoWriteNotice", () => {
  const original = window.fetch;
  const respond = (status: number, body: unknown) =>
    vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
  afterEach(() => { window.fetch = original; vi.useRealTimers(); });

  it("UT-UI-043 shows a toast when a non-GET request is refused with { demo: true } and hides it after 6 s", async () => {
    window.fetch = respond(403, { ok: false, demo: true, error: "x" }) as typeof fetch;
    render(<DemoWriteNotice enabled />);
    expect(screen.queryByTestId("demo-notice")).not.toBeInTheDocument();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => { await window.fetch("/api/channels", { method: "POST" }); });
    expect(await screen.findByTestId("demo-notice")).toHaveTextContent("Read-only demo: nothing was saved.");
    act(() => { vi.advanceTimersByTime(6_000); });
    expect(screen.queryByTestId("demo-notice")).not.toBeInTheDocument();
  });

  it("UT-UI-044 ignores GETs, other 403s and non-JSON bodies; can be dismissed; restores fetch on unmount", async () => {
    const user = userEvent.setup();
    const stub = respond(403, { ok: false }) as typeof fetch;
    window.fetch = stub;
    const { unmount } = render(<DemoWriteNotice enabled />);
    expect(window.fetch).not.toBe(stub); // wrapped while mounted
    await act(async () => { await window.fetch("/api/x", { method: "POST" }); });
    await act(async () => { await window.fetch(new Request("http://localhost/api/x")); });
    expect(screen.queryByTestId("demo-notice")).not.toBeInTheDocument();
    unmount();
    expect(window.fetch).toBe(stub); // restored on unmount

    window.fetch = respond(403, "<html>") as typeof fetch;
    render(<DemoWriteNotice enabled />);
    await act(async () => { await window.fetch("/api/x", { method: "DELETE" }); });
    expect(screen.queryByTestId("demo-notice")).not.toBeInTheDocument();

    cleanup();
    window.fetch = respond(403, { demo: true }) as typeof fetch;
    render(<DemoWriteNotice enabled />);
    await act(async () => { await window.fetch(new Request("http://localhost/api/x", { method: "PUT" })); });
    await user.click(await screen.findByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("demo-notice")).not.toBeInTheDocument();
  });

  it("UT-UI-039 renders nothing and leaves fetch alone when demo mode is off", () => {
    const stub = respond(200, {}) as typeof fetch;
    window.fetch = stub;
    const { container } = render(<DemoWriteNotice enabled={false} />);
    expect(container).toBeEmptyDOMElement();
    expect(window.fetch).toBe(stub);
  });
});
