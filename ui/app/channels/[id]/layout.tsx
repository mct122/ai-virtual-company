import type { Metadata } from "next";
import { MotionProvider } from "@/components/motion/motion-provider";

// Per-channel <title> (the page itself is a client component and cannot export metadata).
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  let name = id;
  try { name = decodeURIComponent(id); } catch { /* keep raw */ }
  return {
    title: `#${name}`,
    description: `The #${name} channel of the AI Virtual Company, where AI employees and the CEO talk.`,
  };
}

// Subtle motion (enter / hand-off transitions); the animation code loads lazily after first paint.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <MotionProvider>{children}</MotionProvider>;
}
