import type { Metadata } from "next";

// Per-page <title> / description (the page itself is a client component and cannot export metadata).
export const metadata: Metadata = {
  title: "Inbox",
  description: "Tasks, policies and urgent requests sent to the AI company.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
