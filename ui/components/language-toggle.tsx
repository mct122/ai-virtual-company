"use client";
import { useLang, type Lang } from "@/lib/i18n";

const OPTIONS: { value: Lang; label: string; title: string }[] = [
  { value: "en", label: "EN", title: "English" },
  { value: "ja", label: "日本語", title: "日本語" }, // i18n-ignore: the language name is always shown in Japanese
];

/** Segmented EN / 日本語 switch. The choice is remembered in localStorage. */
export function LanguageToggle() {
  const { lang, setLang } = useLang();
  return (
    <div role="radiogroup" aria-label="Language" data-testid="language-toggle"
      className="inline-flex rounded-full border border-line bg-panel p-0.5 text-xs">
      {OPTIONS.map(o => {
        const active = lang === o.value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={active} title={o.title}
            data-lang={o.value} lang={o.value}
            // The 日本語 label uses the system font, so English pages never download Noto Sans JP for it.
            style={o.value === "ja" ? { fontFamily: "ui-sans-serif, system-ui, sans-serif" } : undefined}
            onClick={() => setLang(o.value)}
            className={`px-2.5 py-1 rounded-full transition-colors ${
              active ? "bg-neon text-ink font-semibold" : "text-dim hover:text-fg"
            }`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
