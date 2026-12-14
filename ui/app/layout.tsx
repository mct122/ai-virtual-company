import type { Metadata, Viewport } from "next";
import { Noto_Sans_JP, Outfit } from "next/font/google";
import "./globals.css";
import { CompanySidebar } from "@/components/company-sidebar";
import { ProactiveTrigger } from "@/components/proactive-trigger";
import { NotificationManager } from "@/components/notification-manager";
import { DemoWriteNotice } from "@/components/demo-banner";
import { SkipLinkLabel } from "@/components/skip-link";
import { HtmlLangSync } from "@/lib/i18n";
import { isDemoMode } from "@/lib/demo";

// Outfit (variable) for all Latin text. Noto Sans JP is not preloaded: Google Fonts splits it into
// unicode-range slices, so the browser only downloads the slices for Japanese glyphs on screen.
const outfit = Outfit({ subsets: ["latin"], display: "swap", variable: "--font-outfit" });
const notoJp = Noto_Sans_JP({ subsets: ["latin"], display: "swap", preload: false, variable: "--font-noto-jp" });

export const metadata: Metadata = {
  title: { default: "AI Virtual Company", template: "%s · AI Virtual Company" },
  description: "AI Virtual Company: a Slack-style workspace where a team of AI agents (CEO, CTO, CMO, CFO and staff) discuss, plan and ship work. Demo with fictional data.",
  applicationName: "AI Virtual Company",
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${outfit.variable} ${notoJp.variable}`}>
      <body className="font-sans text-fg antialiased">
        <HtmlLangSync />
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:bg-neon focus:text-ink focus:px-3 focus:py-2 focus:rounded-[12px] focus:font-semibold">
          <SkipLinkLabel />
        </a>
        <div className="flex flex-col md:flex-row h-dvh overflow-hidden">
          <CompanySidebar demo={isDemoMode()} />
          <main id="main" tabIndex={-1} className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col focus:outline-none">
            {/* Pages fill the main column (min-h-0 lets them shrink and scroll inside). */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
          </main>
          {/* The read-only demo runs no background agent and never gets new messages, so it neither
              triggers agents nor asks for notification permission on page load. */}
          {!isDemoMode() && <ProactiveTrigger />}
          {!isDemoMode() && <NotificationManager />}
          <DemoWriteNotice enabled={isDemoMode()} />
        </div>
      </body>
    </html>
  );
}
