import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

type ActivityItem = {
  channelId: string;
  channelName: string;
  author: string;
  emoji: string;
  department?: string;
  content: string;
  content_en?: string;  // English variant when the message has one (demo data)
  createdAt: string;
};

/**
 * GET /api/activity
 * Returns the most recent agent messages (latest N across all channels)
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const requested = parseInt(url.searchParams.get("limit") || "20", 10);
  const limit = Number.isFinite(requested) && requested > 0 ? Math.min(requested, 50) : 20;

  const items: ActivityItem[] = [];

  try {
    const channelsFile = path.join(PATHS.channels, "channels.json");
    const channels: { id: string; name: string }[] = JSON.parse(fs.readFileSync(channelsFile, "utf-8"));

    for (const ch of channels) {
      const msgFile = path.join(PATHS.channels, ch.id, "messages.json");
      if (!fs.existsSync(msgFile)) continue;
      try {
        const msgs = JSON.parse(fs.readFileSync(msgFile, "utf-8")) as {
          role: string; author: string; emoji: string; department?: string;
          content: string; content_en?: string; createdAt: string;
        }[];
        for (const m of msgs) {
          if (m.role === "agent") {
            items.push({
              channelId: ch.id,
              channelName: ch.name,
              author: m.author,
              emoji: m.emoji,
              department: m.department,
              content: m.content.slice(0, 120),
              content_en: typeof m.content_en === "string" ? m.content_en.slice(0, 120) : undefined,
              createdAt: m.createdAt,
            });
          }
        }
      } catch { /* skip corrupt file */ }
    }
  } catch { /* no channels */ }

  // Sort newest first and cap the count
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return NextResponse.json(items.slice(0, limit));
}
