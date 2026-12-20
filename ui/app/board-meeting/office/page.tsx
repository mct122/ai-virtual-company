import type { Metadata } from "next";
import { readSampleMeeting } from "@/lib/board-data";
import { readRosterSafe } from "@/lib/roster";
import { OfficeView } from "@/components/office-3d/office-view";
import type { Meeting } from "@/lib/replay";

export const metadata: Metadata = {
  title: { absolute: "3D office · AI Virtual Company" },
  description: "The board meeting replayed in a 3D office: the executives meet in the board room and the plan goes to the PM.",
};

// Read per request, like the board meeting page.
export const dynamic = "force-dynamic";

export default function OfficePage() {
  const meeting = readSampleMeeting() as Meeting | null;
  const agents = readRosterSafe().map(a => ({ key: a.key, department: a.department }));
  if (!meeting) return <OfficeView meeting={{ instruction: "", steps: [] }} agents={agents} />;
  return <OfficeView meeting={meeting} agents={agents} />;
}
