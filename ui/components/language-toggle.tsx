"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { useLang, type Lang } from "@/lib/i18n";

const OPTIONS: { value: Lang; label: string; title: string }[] = [
  { value: "en", label: "EN", title: "English" },
  { value: "ja", label: "日本語", title: "日本語" }, // i18n-ignore: the language name is always shown in Japanese
];

/**
 * Segmented EN / 日本語 switch. The choice is remembered in localStorage.
 * One filled pill sits under the chosen option and slides to the other one (CSS transform,
 * 200 ms; no slide with reduced motion). Until it has been measured, the chosen button is
 * filled itself, so the first paint already shows the choice.
 */
export function LanguageToggle() {
  const { lang, setLang } = useLang();
  const group = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const el = group.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]');
      if (el) setPill({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    // Fonts (日本語) can change the widths after the first paint.
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    group.current?.querySelectorAll("button").forEach(b => ro?.observe(b));
    return () => ro?.disconnect();
  }, [lang]);

  return (
    <div ref={group} role="radiogroup" aria-label="Language" data-testid="language-toggle"
      className="relative inline-flex rounded-full border border-line bg-panel p-0.5 text-xs">
      {pill && (
        <span aria-hidden="true" data-testid="language-pill"
          className="absolute top-0.5 bottom-0.5 left-0 rounded-full bg-neon transition-[transform,width] duration-200 ease-out motion-reduce:transition-none"
          style={{ width: pill.w, transform: `translateX(${pill.x}px)` }} />
      )}
      {OPTIONS.map(o => {
        const active = lang === o.value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={active} title={o.title}
            data-lang={o.value} lang={o.value}
            onClick={() => setLang(o.value)}
            className={`relative px-2.5 py-1 rounded-full transition-colors ${
              active ? `${pill ? "" : "bg-neon "}text-ink font-semibold` : "text-dim hover:text-fg"
            }`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
