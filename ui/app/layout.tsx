import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import { CompanySidebar } from "@/components/company-sidebar";
import { ProactiveTrigger } from "@/components/proactive-trigger";
import { NotificationManager } from "@/components/notification-manager";
import { DemoBanner } from "@/components/demo-banner";

const geist = Geist({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Company Chat",
  description: "AI Virtual Company — 社内チャット",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className="dark">
      <body className={`${geist.className} bg-[#0f1117] text-white antialiased`}>
        <div className="flex h-screen overflow-hidden">
          <CompanySidebar />
          <main className="flex-1 overflow-hidden flex flex-col">
            <DemoBanner />
            {children}
          </main>
          <ProactiveTrigger />
          <NotificationManager />
        </div>
      </body>
    </html>
  );
}
