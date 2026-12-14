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
      className="inline-flex rounded-lg border border-[#2d2f33] bg-[#0d1117] p-0.5 text-xs">
      {OPTIONS.map(o => {
        const active = lang === o.value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={active} title={o.title}
            data-lang={o.value}
            onClick={() => setLang(o.value)}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              active ? "bg-indigo-600 text-white" : "text-[#8b949e] hover:text-white hover:bg-[#2d2f33]"
            }`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
