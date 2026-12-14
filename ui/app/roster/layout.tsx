import type { Metadata } from "next";

// Per-page <title> / description (the page itself is a client component and cannot export metadata).
export const metadata: Metadata = {
  title: "Roster",
  description: "Every AI employee of the virtual company, by department, with their current task.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
