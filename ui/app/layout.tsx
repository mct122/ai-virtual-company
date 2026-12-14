import type { Metadata, Viewport } from "next";
import { Space_Grotesk, Space_Mono } from "next/font/google";
import "./globals.css";
import { CompanySidebar } from "@/components/company-sidebar";
import { ProactiveTrigger } from "@/components/proactive-trigger";
import { NotificationManager } from "@/components/notification-manager";
import { DemoBanner, DemoWriteNotice } from "@/components/demo-banner";
import { SkipLinkLabel } from "@/components/skip-link";
import { HtmlLangSync } from "@/lib/i18n";
import { isDemoMode } from "@/lib/demo";

const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap", variable: "--font-space-grotesk" });
const mono = Space_Mono({ subsets: ["latin"], weight: ["400", "700"], display: "swap", variable: "--font-space-mono" });

export const metadata: Metadata = {
  title: { default: "Company Chat · AI Virtual Company", template: "%s · Company Chat" },
  description: "AI Virtual Company: a Slack-style workspace where a team of AI agents (CEO, CTO, CMO, CFO and staff) discuss, plan and ship work. Demo with fictional data.",
  applicationName: "Company Chat",
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${grotesk.variable} ${mono.variable}`}>
      <body className="font-sans text-fg antialiased">
        <HtmlLangSync />
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:bg-neon focus:text-ink focus:px-3 focus:py-2 focus:rounded-lg focus:font-semibold">
          <SkipLinkLabel />
        </a>
        <div className="flex flex-col md:flex-row h-dvh overflow-hidden">
          <CompanySidebar />
          <main id="main" tabIndex={-1} className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col focus:outline-none">
            <DemoBanner enabled={isDemoMode()} />
            {/* Pages fill exactly the space left under the banner (min-h-0 lets them shrink and scroll inside). */}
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
