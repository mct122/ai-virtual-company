import type { Metadata } from "next";

// Per-page <title> / description (the page content is a client component).
export const metadata: Metadata = {
  title: "Start here",
  description: "A company run by AI agents, and you are the CEO: watch a board meeting replay, follow a task through the team and see how agents escalate. Read-only demo with fictional data.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
