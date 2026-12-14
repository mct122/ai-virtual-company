import type { Metadata } from "next";

// Per-page <title> / description (the page itself is a client component and cannot export metadata).
export const metadata: Metadata = {
  title: "Escalations",
  description: "Items where AI employees need a decision from the CEO.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
