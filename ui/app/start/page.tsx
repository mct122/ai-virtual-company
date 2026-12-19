import { StartContent } from "@/components/start-page";
import { isDemoMode } from "@/lib/demo";
import { readRosterSafe } from "@/lib/roster";
import { teamStats } from "@/lib/project-stats";
import { readBoardPreview } from "@/lib/board-data";

// Server component: counts agents and departments from the roster, so the headline never drifts,
// and reads the board-meeting preview from the sample transcript.
export default function StartPage() {
  const { agents, departments } = teamStats(readRosterSafe());
  return <StartContent agents={agents} departments={departments} demo={isDemoMode()} preview={readBoardPreview()} />;
}
