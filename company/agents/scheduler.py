"""
AI Virtual Company — stand-up scheduler.
A daemon that runs standup.py every day at a set time and dispatches the inbox.

Usage:
    python -X utf8 scheduler.py              # default 09:00
    python -X utf8 scheduler.py --time 08:30 # pick a time
    python -X utf8 scheduler.py --now        # run now (for testing)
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
    print("The schedule library is required. Installing it...")
    subprocess.run([sys.executable, "-m", "pip", "install", "schedule"], check=True)
    import schedule

STANDUP_SCRIPT = Path(__file__).parent / "standup.py"
COMPANY_PY     = Path(__file__).parent / "company.py"
DEFAULT_TIME   = "09:00"
DEFAULT_DISPATCH_INTERVAL = 15   # minutes

# ────────────────────────────
def run_standup():
    """Run standup.py as a subprocess."""
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"\n[{now}] Starting the stand-up...", flush=True)

    result = subprocess.run(
        [sys.executable, "-X", "utf8", str(STANDUP_SCRIPT)],
        cwd=str(STANDUP_SCRIPT.parent),
        capture_output=False,
        text=True,
    )

    if result.returncode != 0:
        print(f"[Warning] standup.py exited with code {result.returncode}", flush=True)

def run_dispatch():
    """Run `company.py dispatch` as a subprocess."""
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    # Nothing in the inbox: skip (keeps the log clean)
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

    print(f"\n[{now}] Tasks in the inbox -> running dispatch...", flush=True)
    result = subprocess.run(
        [sys.executable, "-X", "utf8", str(COMPANY_PY), "dispatch"],
        cwd=str(COMPANY_PY.parent),
        capture_output=False,
        text=True,
    )
    if result.returncode != 0:
        print(f"[Warning] dispatch exited with code {result.returncode}", flush=True)

# ────────────────────────────
def print_status(run_time: str, dispatch_interval: int):
    """Show when the next run happens."""
    now  = datetime.now()
    h, m = map(int, run_time.split(":"))
    next_run = now.replace(hour=h, minute=m, second=0, microsecond=0)
    if next_run <= now:
        next_run += timedelta(days=1)
    diff = next_run - now
    hours, rem = divmod(int(diff.total_seconds()), 3600)
    mins  = rem // 60

    print("=" * 60)
    print("  📅 AI Virtual Company — autonomous scheduler")
    print(f"  Stand-up: every day at {run_time}")
    print(f"  Next stand-up: {next_run.strftime('%Y-%m-%d %H:%M')} (in {hours}h {mins}m)")
    print(f"  Inbox: checked and dispatched every {dispatch_interval} min")
    print("  Stop: Ctrl+C")
    print("=" * 60, flush=True)

# ────────────────────────────
def main():
    parser = argparse.ArgumentParser(description="AI Virtual Company — autonomous scheduler")
    parser.add_argument("--time", default=DEFAULT_TIME,
                        help=f"stand-up time as HH:MM (default: {DEFAULT_TIME})")
    parser.add_argument("--dispatch-interval", type=int, default=DEFAULT_DISPATCH_INTERVAL,
                        dest="dispatch_interval",
                        help=f"inbox check interval in minutes (default: {DEFAULT_DISPATCH_INTERVAL})")
    parser.add_argument("--now", action="store_true",
                        help="run the stand-up now (for testing)")
    parser.add_argument("--dispatch-now", action="store_true",
                        dest="dispatch_now",
                        help="run dispatch now (for testing)")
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
        print(f"Error: invalid time format. Use HH:MM (e.g. 09:00).")
        sys.exit(1)

    # Set up the schedule
    schedule.every().day.at(run_time).do(run_standup)
    schedule.every(args.dispatch_interval).minutes.do(run_dispatch)
    print_status(run_time, args.dispatch_interval)

    # Dispatch once at start-up (handle any queued tasks right away)
    run_dispatch()

    # Main loop
    try:
        while True:
            schedule.run_pending()
            time.sleep(30)
    except KeyboardInterrupt:
        print("\n\nScheduler stopped.")

# ────────────────────────────
if __name__ == "__main__":
    main()
