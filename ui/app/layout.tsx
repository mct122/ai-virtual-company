import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import { CompanySidebar } from "@/components/company-sidebar";
import { ProactiveTrigger } from "@/components/proactive-trigger";
import { NotificationManager } from "@/components/notification-manager";
import { DemoBanner } from "@/components/demo-banner";
import { HtmlLangSync } from "@/lib/i18n";
import { isDemoMode } from "@/lib/demo";

const geist = Geist({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Company Chat",
  description: "AI Virtual Company: a company run by AI agents",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className={`${geist.className} bg-[#0f1117] text-white antialiased`}>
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
