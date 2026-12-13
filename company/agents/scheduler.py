"""
AI Virtual Company — 定例会議スケジューラー
毎日指定時刻に standup.py を自動実行するデーモン

使い方:
    python -X utf8 scheduler.py              # デフォルト 09:00
    python -X utf8 scheduler.py --time 08:30 # 時刻を指定
    python -X utf8 scheduler.py --now        # 今すぐ実行（テスト用）
"""
import sys, os, io, subprocess, argparse, time
from datetime import datetime, timedelta
from pathlib import Path

if sys.stdout.encoding != "utf-8":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
if sys.stdin.encoding != "utf-8":
    sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")

try:
    import schedule
except ImportError:
    print("schedule ライブラリが必要です。インストールしています...")
    subprocess.run([sys.executable, "-m", "pip", "install", "schedule"], check=True)
    import schedule

STANDUP_SCRIPT = Path(__file__).parent / "standup.py"
COMPANY_PY     = Path(__file__).parent / "company.py"
DEFAULT_TIME   = "09:00"
DEFAULT_DISPATCH_INTERVAL = 15   # 分

# ────────────────────────────
def run_standup():
    """standup.py をサブプロセスとして実行する"""
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"\n[{now}] 定例会議を開始します...", flush=True)

    result = subprocess.run(
        [sys.executable, "-X", "utf8", str(STANDUP_SCRIPT)],
        cwd=str(STANDUP_SCRIPT.parent),
        capture_output=False,
        text=True,
    )

    if result.returncode != 0:
        print(f"[警告] standup.py が終了コード {result.returncode} で終了しました", flush=True)

def run_dispatch():
    """company.py dispatch をサブプロセスとして実行する"""
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    # inbox に何もなければスキップ（ログを汚さない）
    agents_dir = COMPANY_PY.parent
    projects_inbox = agents_dir.parent.parent / "projects" / "_inbox"
    inbox = agents_dir / "inbox"
    has_tasks = (
        any(inbox.glob("*.txt")) if inbox.exists() else False
    ) or (
        any(projects_inbox.glob("*.txt")) if projects_inbox.exists() else False
    )
    if not has_tasks:
        return

    print(f"\n[{now}] インボックスにタスクあり → dispatch を実行します...", flush=True)
    result = subprocess.run(
        [sys.executable, "-X", "utf8", str(COMPANY_PY), "dispatch"],
        cwd=str(COMPANY_PY.parent),
        capture_output=False,
        text=True,
    )
    if result.returncode != 0:
        print(f"[警告] dispatch が終了コード {result.returncode} で終了しました", flush=True)

# ────────────────────────────
def print_status(run_time: str, dispatch_interval: int):
    """次回実行時刻を表示する"""
    now  = datetime.now()
    h, m = map(int, run_time.split(":"))
    next_run = now.replace(hour=h, minute=m, second=0, microsecond=0)
    if next_run <= now:
        next_run += timedelta(days=1)
    diff = next_run - now
    hours, rem = divmod(int(diff.total_seconds()), 3600)
    mins  = rem // 60

    print("=" * 60)
    print("  📅 AI Virtual Company — 自律スケジューラー")
    print(f"  定例会議: 毎日 {run_time}")
    print(f"  次回定例: {next_run.strftime('%Y-%m-%d %H:%M')} （あと {hours}時間{mins}分）")
    print(f"  インボックス: {dispatch_interval}分ごとにチェック・dispatch")
    print("  終了: Ctrl+C")
    print("=" * 60, flush=True)

# ────────────────────────────
def main():
    parser = argparse.ArgumentParser(description="AI Virtual Company 自律スケジューラー")
    parser.add_argument("--time", default=DEFAULT_TIME,
                        help=f"定例会議の実行時刻 HH:MM 形式（デフォルト: {DEFAULT_TIME}）")
    parser.add_argument("--dispatch-interval", type=int, default=DEFAULT_DISPATCH_INTERVAL,
                        dest="dispatch_interval",
                        help=f"インボックスのチェック間隔（分、デフォルト: {DEFAULT_DISPATCH_INTERVAL}）")
    parser.add_argument("--now", action="store_true",
                        help="今すぐ定例会議を実行する（テスト用）")
    parser.add_argument("--dispatch-now", action="store_true",
                        dest="dispatch_now",
                        help="今すぐ dispatch を実行する（テスト用）")
    args = parser.parse_args()

    if args.now:
        run_standup()
        return
    if args.dispatch_now:
        run_dispatch()
        return

    run_time = args.time
    try:
        datetime.strptime(run_time, "%H:%M")
    except ValueError:
        print(f"エラー: 時刻の形式が正しくありません。HH:MM で指定してください（例: 09:00）")
        sys.exit(1)

    # スケジュール設定
    schedule.every().day.at(run_time).do(run_standup)
    schedule.every(args.dispatch_interval).minutes.do(run_dispatch)
    print_status(run_time, args.dispatch_interval)

    # 起動直後に dispatch を1回実行（溜まったタスクを即処理）
    run_dispatch()

    # メインループ
    try:
        while True:
            schedule.run_pending()
            time.sleep(30)
    except KeyboardInterrupt:
        print("\n\nスケジューラーを停止しました。")

# ────────────────────────────
if __name__ == "__main__":
    main()
