import type { Metadata } from "next";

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

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
