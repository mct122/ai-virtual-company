import type { Metadata } from "next";
import { Space_Grotesk, Space_Mono } from "next/font/google";
import "./globals.css";
import { CompanySidebar } from "@/components/company-sidebar";
import { ProactiveTrigger } from "@/components/proactive-trigger";
import { NotificationManager } from "@/components/notification-manager";
import { DemoBanner } from "@/components/demo-banner";
import { HtmlLangSync } from "@/lib/i18n";
import { isDemoMode } from "@/lib/demo";

const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-space-grotesk" });
const mono = Space_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-space-mono" });

export const metadata: Metadata = {
  title: "Company Chat",
  description: "AI Virtual Company: a company run by AI agents",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${grotesk.variable} ${mono.variable}`}>
      <body className="font-sans text-fg antialiased">
        <HtmlLangSync />
        <div className="flex h-screen overflow-hidden">
          <CompanySidebar />
          <main className="flex-1 overflow-hidden flex flex-col">
            <DemoBanner enabled={isDemoMode()} />
            {children}
          </main>
          <ProactiveTrigger />
          <NotificationManager />
        </div>
      </body>
    </html>
  );
}
