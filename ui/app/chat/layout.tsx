import type { Metadata } from "next";

// Per-page <title> / description (the page itself is a client component and cannot export metadata).
export const metadata: Metadata = {
  title: "Chat",
  description: "Chat one-on-one with any AI employee of the virtual company.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
