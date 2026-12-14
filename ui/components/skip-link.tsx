"use client";
import { useLang } from "@/lib/i18n";

/** Text of the "skip to content" link in the root layout (the layout itself is a server component). */
export function SkipLinkLabel() {
  const { tr } = useLang();
  return <>{tr("本文へスキップ", "Skip to content")}</>;
}
