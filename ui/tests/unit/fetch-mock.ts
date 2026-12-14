import { vi } from "vitest";

// Route-table fetch mock for page-level component tests: keys are "METHOD /url" (GET when no method).
// A handler returns a Response, a body to send as JSON, or throws to simulate a network error.
export type Handler = (init?: RequestInit) => unknown;

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

export function installFetch(routes: Record<string, Handler>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const handler = routes[`${init?.method ?? "GET"} ${url}`];
    if (!handler) return json({ ok: true });
    const out = await handler(init);
    return out instanceof Response ? out : json(out);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** The parsed JSON body of the last call to `METHOD url`. */
export function lastBody(fetchMock: ReturnType<typeof installFetch>, method: string, url: string) {
  const call = [...fetchMock.mock.calls].reverse().find(c => c[0] === url && (c[1]?.method ?? "GET") === method);
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
}

export function stubBrowserApis() {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }));
}
