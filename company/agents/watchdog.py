"""
AI Virtual Company — インボックス監視デーモン
新しい .txt ファイルが inbox フォルダに追加されたら自動でdispatchを実行する

使い方:
    python -X utf8 watchdog.py          # 監視開始
    python -X utf8 watchdog.py --once   # 1回だけチェックして終了（テスト用）
    python -X utf8 watchdog.py --interval 30  # 30秒ごとにチェック（デフォルト: 10秒）
"""
import sys, os, io, time, subprocess, argparse
from datetime import datetime
from pathlib import Path

if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

AGENTS_DIR    = Path(__file__).parent
COMPANY_PY    = AGENTS_DIR / "company.py"
ROOT_DIR      = AGENTS_DIR.parent.parent
INBOX_DIRS    = [
    ROOT_DIR / "inbox",                              # CEO指示インボックス（メイン）
    AGENTS_DIR / "inbox",                            # 社内インボックス
    AGENTS_DIR.parent.parent / "projects" / "_inbox",
]
DEFAULT_INTERVAL = 10   # 秒

# ────────────────────────────
def get_txt_files(inbox_dir: Path) -> set[Path]:
    """inboxフォルダの .txt ファイル一覧を返す（README.md等は除外）"""
    if not inbox_dir.exists():
        return set()
    return {
        f for f in inbox_dir.glob("*.txt")
        if not f.name.startswith(".")
    }

def run_dispatch():
    """company.py dispatch をサブプロセスとして実行する"""
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"\n[{now}] 新規タスクを検出 → dispatch を実行します...", flush=True)
    result = subprocess.run(
        [sys.executable, "-X", "utf8", str(COMPANY_PY), "dispatch"],
        cwd=str(AGENTS_DIR),
        text=True,
    )
    if result.returncode != 0:
        print(f"[警告] dispatch が終了コード {result.returncode} で終了しました", flush=True)

# ────────────────────────────
def check_once(known_files: dict[Path, set[Path]]) -> tuple[bool, dict[Path, set[Path]]]:
    """
    各inboxをチェックして新規ファイルがあれば dispatch を呼ぶ。
    Returns: (新規ファイルがあったか, 更新後のknown_files)
    """
    new_found = False
    for inbox_dir in INBOX_DIRS:
        current = get_txt_files(inbox_dir)
        prev    = known_files.get(inbox_dir, None)

        if prev is None:
            # 初回スキャン: 既存ファイルを記録するだけ（実行しない）
            known_files[inbox_dir] = current
            if current:
                print(f"  📂 {inbox_dir.name}/ — 既存ファイル {len(current)}件 を記録", flush=True)
            continue

        new_files = current - prev
        if new_files:
            for f in sorted(new_files):
                print(f"  📄 新規ファイル検出: {inbox_dir.name}/{f.name}", flush=True)
            new_found = True
            known_files[inbox_dir] = current

    return new_found, known_files

# ────────────────────────────
def main():
    parser = argparse.ArgumentParser(description="インボックス監視デーモン")
    parser.add_argument("--interval", type=int, default=DEFAULT_INTERVAL,
                        help=f"チェック間隔（秒、デフォルト: {DEFAULT_INTERVAL}）")
    parser.add_argument("--once", action="store_true",
                        help="1回だけチェックして終了（テスト用）")
    args = parser.parse_args()

    # 監視対象フォルダを作成
    for d in INBOX_DIRS:
        d.mkdir(parents=True, exist_ok=True)

    print("=" * 60)
    print("  👁  AI Virtual Company — インボックス監視デーモン")
    print(f"  チェック間隔: {args.interval}秒")
    print("  監視対象:")
    for d in INBOX_DIRS:
        print(f"    - {d}")
    print("  終了: Ctrl+C")
    print("=" * 60, flush=True)

    # --once モード
    if args.once:
        known: dict[Path, set[Path]] = {}
        # 初回スキャン（記録のみ）
        check_once(known)
        # 実際にdispatchを呼ぶ（テスト用なので無条件実行）
        print("\n[テストモード] dispatch を強制実行します...")
        run_dispatch()
        return

    # 連続監視モード
    known: dict[Path, set[Path]] = {}
    try:
        while True:
            new_found, known = check_once(known)
            if new_found:
                run_dispatch()
                # dispatch後に現在のファイル一覧を再取得
                for inbox_dir in INBOX_DIRS:
                    known[inbox_dir] = get_txt_files(inbox_dir)

            time.sleep(args.interval)

    except KeyboardInterrupt:
        print("\n\n監視デーモンを停止しました。")

# ────────────────────────────
if __name__ == "__main__":
    main()
