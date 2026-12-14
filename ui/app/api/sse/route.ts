import { NextRequest } from "next/server";
import fs from "fs";
import path from "path";
import { ROOT } from "@/lib/paths";
import { isDemoMode } from "@/lib/demo";

export const dynamic = "force-dynamic";


// Directories to watch
// channels/ : channels.json + messages.json etc. inside each channel folder
// dm/       : company/agents/dm/*.json
const WATCH_DIRS = [
  path.join(ROOT, "channels"),
  path.join(ROOT, "company", "agents", "dm"),
];

export async function GET(req: NextRequest) {
  // Demo data never changes, so there is nothing to stream. 204 tells EventSource not to reconnect.
  if (isDemoMode()) return new Response(null, { status: 204 });
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;

      // Helper for sending SSE events
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(
              `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
            )
          );
        } catch {
          // Ignore if the controller is already closed
        }
      };

      // Notify that the connection is established
      send("connected", { ts: new Date().toISOString() });

      // Debounce timer (merges changes within 300ms into a single push)
      let debounceTimer: NodeJS.Timeout | null = null;
      const debouncedNotify = () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          send("update", { ts: new Date().toISOString() });
        }, 300);
      };

      // Manage the fs.watch watchers together
      const watchers: fs.FSWatcher[] = [];

      for (const dir of WATCH_DIRS) {
        try {
          // Skip if the directory does not exist
          if (!fs.existsSync(dir)) continue;

          // recursive: true also watches subdirectories (each channel folder)
          const watcher = fs.watch(dir, { recursive: true }, (eventType, filename) => {
            // Only JSON file changes matter
            if (!filename || !filename.toString().endsWith(".json")) return;
            debouncedNotify();
          });

          watcher.on("error", () => {
            // Ignore watch errors (e.g. directory deleted)
          });

          watchers.push(watcher);
        } catch {
          // Ignore failure to start watching
        }
      }

      // keepalive: send a ping every 30 seconds to keep the connection open
      const pingInterval = setInterval(() => {
        send("ping", { ts: new Date().toISOString() });
      }, 30_000);

      // Clean up when the client disconnects
      req.signal.addEventListener("abort", () => {
        closed = true;

        // Stop the debounce timer
        if (debounceTimer) clearTimeout(debounceTimer);

        // Stop the keepalive timer
        clearInterval(pingInterval);

        // Stop all watchers
        for (const watcher of watchers) {
          try { watcher.close(); } catch { /* ignore */ }
        }

        // Close the stream
        try { controller.close(); } catch { /* ignore */ }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      // Disable Nginx buffering (so SSE arrives in real time)
      "X-Accel-Buffering": "no",
    },
  });
}
