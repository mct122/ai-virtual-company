import type { Metadata } from "next";
import { MotionProvider } from "@/components/motion/motion-provider";
import { InitialAgentProvider } from "@/components/dm/initial-agent";
import { readRosterSafe } from "@/lib/roster";

// Per-DM <title> (the page itself is a client component and cannot export metadata).
export async function generateMetadata({ params }: { params: Promise<{ employee: string }> }): Promise<Metadata> {
  const { employee } = await params;
  let name = employee;
  try { name = decodeURIComponent(employee); } catch { /* keep raw */ }
  return {
    title: `DM · ${name}`,
    description: `Direct messages with ${name}, an AI employee of the AI Virtual Company.`,
  };
}

// Subtle motion (enter / hand-off transitions); the animation code loads lazily after first paint.
// The DM partner is looked up on the server, so the header is complete in the first HTML.
export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ employee: string }> }) {
  const { employee } = await params;
  let key = employee;
  try { key = decodeURIComponent(employee); } catch { /* keep raw */ }
  const agent = readRosterSafe().find(a => a.key === key) ?? null;
  return (
    <InitialAgentProvider agent={agent}>
      <MotionProvider>{children}</MotionProvider>
    </InitialAgentProvider>
  );
}
