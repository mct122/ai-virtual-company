import { NextRequest } from "next/server";
import fs from "fs";
import path from "path";
import { ROOT } from "@/lib/paths";
import { isDemoMode } from "@/lib/demo";

export const dynamic = "force-dynamic";


// 監視対象ディレクトリ
// channels/ : channels.json + 各チャンネルフォルダ内の messages.json など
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

      // SSEイベント送信ヘルパー
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(
              `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
            )
          );
        } catch {
          // コントローラーが閉じている場合は無視
        }
      };

      // 接続確立を通知
      send("connected", { ts: new Date().toISOString() });

      // デバウンスタイマー（300ms以内の連続変更をまとめて1回のpushにする）
      let debounceTimer: NodeJS.Timeout | null = null;
      const debouncedNotify = () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          send("update", { ts: new Date().toISOString() });
        }, 300);
      };

      // fs.watch ウォッチャーをまとめて管理
      const watchers: fs.FSWatcher[] = [];

      for (const dir of WATCH_DIRS) {
        try {
          // ディレクトリが存在しない場合はスキップ
          if (!fs.existsSync(dir)) continue;

          // recursive: true でサブディレクトリ（各チャンネルフォルダ）も監視
          const watcher = fs.watch(dir, { recursive: true }, (eventType, filename) => {
            // JSONファイルの変化のみ対象
            if (!filename || !filename.toString().endsWith(".json")) return;
            debouncedNotify();
          });

          watcher.on("error", () => {
            // ウォッチエラーは無視（ディレクトリ削除など）
          });

          watchers.push(watcher);
        } catch {
          // ウォッチ開始失敗は無視
        }
      }

      // keepalive: 30秒ごとに ping を送信して接続を維持
      const pingInterval = setInterval(() => {
        send("ping", { ts: new Date().toISOString() });
      }, 30_000);

      // クライアント切断時のクリーンアップ
      req.signal.addEventListener("abort", () => {
        closed = true;

        // デバウンスタイマーを停止
        if (debounceTimer) clearTimeout(debounceTimer);

        // keepaliveタイマーを停止
        clearInterval(pingInterval);

        // 全ウォッチャーを停止
        for (const watcher of watchers) {
          try { watcher.close(); } catch { /* 無視 */ }
        }

        // ストリームを閉じる
        try { controller.close(); } catch { /* 無視 */ }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      // Nginx のバッファリングを無効化（SSEがリアルタイムに届くように）
      "X-Accel-Buffering": "no",
    },
  });
}
