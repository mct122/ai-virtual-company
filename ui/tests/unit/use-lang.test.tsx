// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, render, renderHook } from "@testing-library/react";
import { HtmlLangSync, setLang, useLang } from "@/lib/i18n";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.lang = "";
});

describe("useLang", () => {
  it("UT-UI-020 defaults to English with the en-US locale when nothing is stored", () => {
    const { result } = renderHook(() => useLang());
    expect(result.current.lang).toBe("en");
    expect(result.current.locale).toBe("en-US");
    expect(result.current.tr("保存", "Save")).toBe("Save");
  });

  it("UT-UI-021 reads a stored ja choice", () => {
    localStorage.setItem("vc_lang", "ja");
    const { result } = renderHook(() => useLang());
    expect(result.current.lang).toBe("ja");
    expect(result.current.locale).toBe("ja-JP");
    expect(result.current.tr("保存", "Save")).toBe("保存");
  });

  it("UT-UI-022 normalizes an invalid stored value to English", () => {
    localStorage.setItem("vc_lang", "klingon");
    const { result } = renderHook(() => useLang());
    expect(result.current.lang).toBe("en");
  });

  it("UT-UI-023 setLang persists to localStorage and dispatches vc-lang-change", () => {
    const listener = vi.fn();
    window.addEventListener("vc-lang-change", listener);
    const { result } = renderHook(() => useLang());
    act(() => result.current.setLang("ja"));
    expect(localStorage.getItem("vc_lang")).toBe("ja");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(result.current.lang).toBe("ja");
    window.removeEventListener("vc-lang-change", listener);
  });

  it("UT-UI-024 updates every other hook instance in the tab", () => {
    const a = renderHook(() => useLang());
    const b = renderHook(() => useLang());
    act(() => setLang("ja"));
    expect(a.result.current.lang).toBe("ja");
    expect(b.result.current.lang).toBe("ja");
    act(() => setLang("en"));
    expect(a.result.current.lang).toBe("en");
    expect(b.result.current.lang).toBe("en");
  });

  it("UT-UI-025 reacts to a storage event for vc_lang from another tab", () => {
    const { result } = renderHook(() => useLang());
    act(() => {
      localStorage.setItem("vc_lang", "ja");
      window.dispatchEvent(new StorageEvent("storage", { key: "vc_lang" }));
    });
    expect(result.current.lang).toBe("ja");
  });

  it("UT-UI-026 pick and dept follow the current language", () => {
    const { result } = renderHook(() => useLang());
    const item = { name: "営業", name_en: "Sales" };
    expect(result.current.pick(item, "name")).toBe("Sales");
    expect(result.current.dept("開発")).toBe("Engineering");
    act(() => setLang("ja"));
    expect(result.current.pick(item, "name")).toBe("営業");
    expect(result.current.dept("開発")).toBe("開発");
  });

  it("UT-UI-027 keeps working when localStorage throws (private mode)", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    const { result } = renderHook(() => useLang());
    expect(result.current.lang).toBe("en");
    expect(() => act(() => setLang("ja"))).not.toThrow();
    get.mockRestore();
    set.mockRestore();
  });

  it("UT-UI-028 returns a stable object while the language does not change", () => {
    const { result, rerender } = renderHook(() => useLang());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});

describe("HtmlLangSync", () => {
  it("UT-UI-030 sets document.documentElement.lang and follows changes", () => {
    const { container } = render(<HtmlLangSync />);
    expect(container.innerHTML).toBe("");
    expect(document.documentElement.lang).toBe("en");
    act(() => setLang("ja"));
    expect(document.documentElement.lang).toBe("ja");
  });
});
