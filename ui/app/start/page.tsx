import { StartContent } from "@/components/start-page";
import { isDemoMode } from "@/lib/demo";
import { readRosterSafe } from "@/lib/roster";
import { teamStats } from "@/lib/project-stats";

// Server component: counts agents and departments from the roster, so the headline never drifts.
export default function StartPage() {
  const { agents, departments } = teamStats(readRosterSafe());
  return <StartContent agents={agents} departments={departments} demo={isDemoMode()} />;
}
