// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { MsgContent } from "@/components/msg-content";

const agents = [{ key: "Morgan", full_name: "Morgan（プロジェクトマネージャー）", emoji: "📋", department: "PM" }];
const renderMsg = (content: string, extra: { query?: string } = {}) =>
  render(<MsgContent content={content} agents={agents} {...extra} />).container;

describe("MsgContent", () => {
  it("UT-UI-050 renders plain text inside a pre-wrap wrapper", () => {
    const c = renderMsg("hello world");
    expect(c.firstChild).toHaveClass("whitespace-pre-wrap");
    expect(c.textContent).toBe("hello world");
  });

  it("UT-UI-051 renders **bold** and *italic*", () => {
    const c = renderMsg("a **strong** and *soft* word");
    expect(c.querySelector("strong")?.textContent).toBe("strong");
    expect(c.querySelector("em")?.textContent).toBe("soft");
  });

  it("UT-UI-052 renders `inline code` as <code>", () => {
    const c = renderMsg("run `npm test` now");
    const code = c.querySelector("code");
    expect(code?.textContent).toBe("npm test");
    expect(c.querySelector("pre")).toBeNull();
  });

  it("UT-UI-053 renders fenced code blocks as <pre> and keeps their content literal", () => {
    const c = renderMsg("before\n```ts\nconst a = **1**;\n```\nafter");
    const pre = c.querySelector("pre");
    expect(pre?.textContent).toBe("const a = **1**;");
    expect(pre?.querySelector("strong")).toBeNull();
    expect(c.textContent).toContain("before");
    expect(c.textContent).toContain("after");
  });

  it("UT-UI-054 highlights mentions of known agents, @all and @CEO as chips", () => {
    const c = renderMsg("@Morgan @all @CEO please check");
    const chips = [...c.querySelectorAll("span")].filter(s => s.className.includes("border-neon/40"));
    expect(chips.map(s => s.textContent)).toEqual(["@Morgan", "@all", "@CEO"]);
  });

  it("UT-UI-055 renders unknown mentions as plain coloured text, not chips", () => {
    const c = renderMsg("hi @Nobody");
    const span = [...c.querySelectorAll("span")].find(s => s.textContent === "@Nobody");
    expect(span).toBeDefined();
    expect(span!.className).not.toContain("border-neon/40");
    expect(span!.className).toContain("text-neon");
  });

  it("UT-UI-056 supports Japanese mentions", () => {
    const c = renderMsg("@田中 さん");
    expect([...c.querySelectorAll("span")].some(s => s.textContent === "@田中")).toBe(true);
  });

  it("UT-UI-057 renders headings (#, ##, ###)", () => {
    const c = renderMsg("# Title\n## Sub\n### Small");
    const divs = [...c.querySelectorAll("div")];
    expect(divs.map(d => d.textContent)).toEqual(["Title", "Sub", "Small"]);
    expect(divs[0].className).toContain("text-base");
    expect(divs[1].className).toContain("font-bold");
    expect(divs[2].className).toContain("font-semibold");
  });

  it("UT-UI-058 groups consecutive bullets into one list", () => {
    const c = renderMsg("- one\n* two\n- **three**\ntext");
    const lists = c.querySelectorAll("ul");
    expect(lists).toHaveLength(1);
    expect(lists[0].querySelectorAll("li")).toHaveLength(3);
    expect(lists[0].querySelector("strong")?.textContent).toBe("three");
  });

  it("UT-UI-059 turns empty lines into <br>", () => {
    const c = renderMsg("a\n\nb");
    expect(c.querySelectorAll("br")).toHaveLength(1);
  });

  it("UT-UI-060 keeps URLs as plain text (no autolinking, so no javascript: links)", () => {
    const c = renderMsg("see https://example.com and javascript:alert(1)");
    expect(c.querySelector("a")).toBeNull();
    expect(c.textContent).toContain("https://example.com");
  });

  it("UT-UI-061 highlights the search query case-insensitively with <mark>", () => {
    const c = renderMsg("Release Plan ready", { query: "plan" });
    expect(c.querySelector("mark")?.textContent).toBe("Plan");
    expect(c.textContent).toBe("Release Plan ready");
  });

  it("UT-UI-062 does not mark anything when the query is empty or absent", () => {
    expect(renderMsg("Release plan").querySelector("mark")).toBeNull();
    expect(renderMsg("Release plan", { query: "zzz" }).querySelector("mark")).toBeNull();
  });

  it("UT-UI-063 does not turn <script> in content into a DOM element", () => {
    const c = renderMsg('<script>window.__pwned = 1</script> hi');
    expect(c.querySelector("script")).toBeNull();
    expect(c.textContent).toContain("<script>");
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it("UT-UI-064 does not turn <img onerror> into a DOM element (also inside bold, code and bullets)", () => {
    const payload = '<img src=x onerror="alert(1)">';
    const c = renderMsg(`${payload}\n**${payload}**\n\`${payload}\`\n- ${payload}\n\`\`\`\n${payload}\n\`\`\``);
    expect(c.querySelector("img")).toBeNull();
    expect(c.querySelector("[onerror]")).toBeNull();
    expect(c.textContent).toContain("<img src=x");
  });

  it("UT-UI-065 does not inject HTML through the search query", () => {
    const c = renderMsg("text <b>x</b>", { query: "<b>" });
    expect(c.querySelector("b")).toBeNull();
    expect(c.querySelector("mark")?.textContent).toBe("<b>");
  });
});
