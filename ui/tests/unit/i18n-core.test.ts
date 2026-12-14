import { describe, it, expect } from "vitest";
import {
  DEFAULT_LANG, DEPARTMENT_EN, LANGS, LANG_STORAGE_KEY,
  departmentLabel, localeOf, normalizeLang, pickField, translate,
} from "@/lib/i18n-core";

describe("i18n-core constants", () => {
  it("UT-UI-001 exposes en/ja with English as the default and vc_lang as the storage key", () => {
    expect(LANGS).toEqual(["en", "ja"]);
    expect(DEFAULT_LANG).toBe("en");
    expect(LANG_STORAGE_KEY).toBe("vc_lang");
  });
});

describe("normalizeLang", () => {
  it("UT-UI-002 keeps supported languages", () => {
    expect(normalizeLang("en")).toBe("en");
    expect(normalizeLang("ja")).toBe("ja");
  });
  it.each([null, undefined, "", "fr", "JA", "EN", 1, {}, ["ja"]])(
    "UT-UI-003 falls back to English for %j",
    v => expect(normalizeLang(v)).toBe("en"),
  );
});

describe("translate", () => {
  it("UT-UI-004 returns the Japanese string for ja and the English one for en", () => {
    expect(translate("ja", "保存", "Save")).toBe("保存");
    expect(translate("en", "保存", "Save")).toBe("Save");
  });
});

describe("pickField", () => {
  const obj = { name: "営業会議", name_en: "Sales meeting", note: "メモ", note_en: "", count: 3, label: "ラベル", label_en: 5 };
  it("UT-UI-005 uses the _en field in English", () => expect(pickField(obj, "name", "en")).toBe("Sales meeting"));
  it("UT-UI-006 uses the original field in Japanese even when _en exists", () => expect(pickField(obj, "name", "ja")).toBe("営業会議"));
  it("UT-UI-007 falls back to the original field when _en is an empty string", () => expect(pickField(obj, "note", "en")).toBe("メモ"));
  it("UT-UI-008 falls back when _en is missing or not a string", () => {
    expect(pickField({ title: "タイトル" }, "title", "en")).toBe("タイトル");
    expect(pickField(obj, "label", "en")).toBe("ラベル");
  });
  it("UT-UI-009 returns '' for non-string or missing fields and for null/undefined objects", () => {
    expect(pickField(obj, "count", "en")).toBe("");
    expect(pickField(obj, "missing", "ja")).toBe("");
    expect(pickField(null, "name", "en")).toBe("");
    expect(pickField(undefined, "name", "ja")).toBe("");
  });
});

describe("departmentLabel", () => {
  it.each(Object.entries(DEPARTMENT_EN))("UT-UI-010 maps %s to %s in English and keeps it in Japanese", (ja, en) => {
    expect(departmentLabel(ja, "en")).toBe(en);
    expect(departmentLabel(ja, "ja")).toBe(ja);
  });
  it("UT-UI-011 covers all 11 departments of roster.py", () => {
    expect(Object.keys(DEPARTMENT_EN)).toHaveLength(11);
  });
  it("UT-UI-012 keeps unknown departments as they are and returns '' for empty input", () => {
    expect(departmentLabel("総務", "en")).toBe("総務");
    expect(departmentLabel(undefined, "en")).toBe("");
    expect(departmentLabel("", "ja")).toBe("");
  });
});

describe("localeOf", () => {
  it("UT-UI-013 maps ja to ja-JP and en to en-US", () => {
    expect(localeOf("ja")).toBe("ja-JP");
    expect(localeOf("en")).toBe("en-US");
  });
});
