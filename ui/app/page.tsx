import { redirect } from "next/navigation";
import { isDemoMode } from "@/lib/demo";

// The public demo opens on the "Start here" page; a local workspace opens on #general.
export default function Home() {
  redirect(isDemoMode() ? "/start" : "/channels/general");
}
