"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLang } from "@/lib/i18n";

/** Themed, bilingual 404 page (rendered by app/not-found.tsx). */
export function NotFoundContent() {
  const { tr } = useLang();
  const pathname = usePathname();
  return (
    <div className="h-full overflow-auto" data-testid="not-found">
      <div className="max-w-3xl mx-auto px-5 md:px-10 py-16">
        <p className="pill bg-neon/10 text-neon-text mb-4">404</p>
        <h1 className="page-title text-[40px] md:text-[52px] text-fg">{tr("ページが見つかりません", "Page not found")}</h1>
        <p className="text-soft mt-5 leading-relaxed">
          {tr("お探しのページは存在しないか、移動した可能性があります。", "The page you are looking for does not exist or has moved.")}
        </p>
        {pathname && <p className="tabular-nums text-xs text-dim mt-2 break-all">{pathname}</p>}
        <div className="flex flex-wrap gap-3 mt-8">
          <Link href="/channels/general"
            className="bg-neon hover:bg-neon-hover text-ink font-semibold text-sm px-4 py-2 rounded-full transition-colors">
            {tr("#general に戻る", "Back to #general")}
          </Link>
          <Link href="/roster"
            className="border border-line text-soft hover:text-neon-text hover:border-neon text-sm px-4 py-2 rounded-[12px] transition-colors">
            {tr("社員名簿を見る", "View the roster")}
          </Link>
        </div>
      </div>
    </div>
  );
}
