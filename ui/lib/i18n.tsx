"use client";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import {
  DEFAULT_LANG, LANG_STORAGE_KEY, departmentLabel, localeOf, normalizeLang, pickField, translate,
  type Lang,
} from "./i18n-core";

export type { Lang } from "./i18n-core";

// The chosen language lives in localStorage, so it survives reloads and is shared
// by every component. A custom event tells components in this tab to re-render.
const LANG_EVENT = "vc-lang-change";

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === LANG_STORAGE_KEY) onChange(); };
  window.addEventListener(LANG_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(LANG_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function readStoredLang(): Lang {
  try { return normalizeLang(localStorage.getItem(LANG_STORAGE_KEY)); } catch { return DEFAULT_LANG; }
}

export function setLang(lang: Lang) {
  try { localStorage.setItem(LANG_STORAGE_KEY, lang); } catch { /* private mode: keep in-memory only */ }
  window.dispatchEvent(new Event(LANG_EVENT));
}

/**
 * Current UI language and helpers. English is the default (also during server
 * rendering); a stored choice is applied right after hydration.
 *
 *   const { tr } = useLang();  tr("保存", "Save")
 */
export function useLang() {
  const lang = useSyncExternalStore(subscribe, readStoredLang, () => DEFAULT_LANG);
  const tr = useCallback((ja: string, en: string) => translate(lang, ja, en), [lang]);
  const pick = useCallback(<T extends object>(obj: T | null | undefined, field: string) => pickField(obj, field, lang), [lang]);
  const dept = useCallback((d: string | undefined) => departmentLabel(d, lang), [lang]);
  return useMemo(() => ({ lang, setLang, tr, pick, dept, locale: localeOf(lang) }), [lang, tr, pick, dept]);
}

/** Keeps <html lang> in sync with the chosen language (for screen readers and fonts). */
export function HtmlLangSync() {
  const { lang } = useLang();
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return null;
}
