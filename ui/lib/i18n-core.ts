// Language logic shared by the UI and its unit tests (no React, no imports, so
// `node --test` can load it directly with Node's built-in type stripping).

export type Lang = "en" | "ja";

export const LANGS: readonly Lang[] = ["en", "ja"];
export const DEFAULT_LANG: Lang = "en";
export const LANG_STORAGE_KEY = "vc_lang";

/** Turn any stored or requested value into a supported language (English by default). */
export function normalizeLang(value: unknown): Lang {
  return value === "ja" || value === "en" ? value : DEFAULT_LANG;
}

/** Pick the string for the current language. Both versions are required at every call site. */
export function translate(lang: Lang, ja: string, en: string): string {
  return lang === "ja" ? ja : en;
}

/**
 * Read a localized data field: `obj[field + "_en"]` in English when present,
 * otherwise the original field (data written by the agents is Japanese only).
 */
export function pickField<T extends object>(obj: T | null | undefined, field: string, lang: Lang): string {
  if (!obj) return "";
  const rec = obj as Record<string, unknown>;
  if (lang === "en") {
    const en = rec[`${field}_en`];
    if (typeof en === "string" && en.length > 0) return en;
  }
  const v = rec[field];
  return typeof v === "string" ? v : "";
}

/** Department names as stored in roster.py (Japanese) → English labels. */
export const DEPARTMENT_EN: Record<string, string> = {
  "PM": "PM",
  "QA": "QA",
  "インフラ": "Infrastructure",
  "データ分析": "Data Analytics",
  "マーケ": "Marketing",
  "リサーチ": "Research",
  "個人サポート": "Personal Support",
  "法務": "Legal",
  "秘書": "Secretary",
  "経理": "Finance",
  "開発": "Engineering",
};

export function departmentLabel(dept: string | undefined, lang: Lang): string {
  if (!dept) return "";
  return lang === "en" ? DEPARTMENT_EN[dept] ?? dept : dept;
}

/** Locale for dates and numbers. */
export function localeOf(lang: Lang): string {
  return lang === "ja" ? "ja-JP" : "en-US";
}
