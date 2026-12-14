import type { Metadata } from "next";

// Per-page <title> / description (the page itself is a client component and cannot export metadata).
export const metadata: Metadata = {
  title: "Projects",
  description: "Projects run by the AI employees: tasks, progress, deliverables and docs.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
