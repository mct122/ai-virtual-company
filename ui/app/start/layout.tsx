import type { Metadata } from "next";
import { MotionProvider } from "@/components/motion/motion-provider";

// Per-page <title> / description (the page content is a client component).
export const metadata: Metadata = {
  title: "Start here",
  description: "A company run by AI agents, and you are the CEO: watch a board meeting replay, follow a task through the team and see how agents escalate. Read-only demo with fictional data.",
};

// The board-meeting preview fades its messages in; the animation code loads lazily after first paint.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <MotionProvider>{children}</MotionProvider>;
}
