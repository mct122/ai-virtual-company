import type { Metadata } from "next";

// Per-page <title> / description (the page itself is a client component and cannot export metadata).
export const metadata: Metadata = {
  title: "Board meeting",
  description: "Watch the AI board (CEO, CTO, CMO, CFO, COO) turn one CEO instruction into a plan.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
