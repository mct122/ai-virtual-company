import { readSampleMeeting } from "@/lib/board-data";
import { BoardMeetingView, type SampleMeeting } from "@/components/board-meeting/board-meeting-view";

// Read per request (like the API it replaces on first load), so a changed sample shows up at once.
export const dynamic = "force-dynamic";

/** The sample meeting is read on the server and rendered into the HTML; only the controls hydrate. */
export default async function BoardMeetingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { autoplay } = await searchParams;
  return <BoardMeetingView initial={readSampleMeeting() as SampleMeeting | null} initialAutoplay={autoplay === "1"} />;
}
