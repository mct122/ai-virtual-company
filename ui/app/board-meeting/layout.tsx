import type { Metadata } from "next";
import { MotionProvider } from "@/components/motion/motion-provider";

// Per-page <title> / description (the page itself is a client component and cannot export metadata).
export const metadata: Metadata = {
  title: "Board meeting",
  description: "Watch the AI board (CEO, CTO, CMO, CFO, COO) turn one CEO instruction into a plan.",
};

// Subtle motion (enter / hand-off transitions); the animation code loads lazily after first paint.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <MotionProvider>{children}</MotionProvider>;
}
