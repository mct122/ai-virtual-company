"""
AI Virtual Company — inbox watcher daemon.
Runs dispatch automatically when a new .txt file appears in an inbox folder.

Usage:
    python -X utf8 watchdog.py          # start watching
    python -X utf8 watchdog.py --once   # check once and exit (for testing)
    python -X utf8 watchdog.py --interval 30  # check every 30 s (default: 10 s)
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
    ROOT_DIR / "inbox",                              # CEO instruction inbox (main)
    AGENTS_DIR / "inbox",                            # internal inbox
    AGENTS_DIR.parent.parent / "projects" / "_inbox",
]
DEFAULT_INTERVAL = 10   # seconds

# ────────────────────────────
def get_txt_files(inbox_dir: Path) -> set[Path]:
    """The .txt files in an inbox folder (README.md and the like are ignored)."""
    if not inbox_dir.exists():
        return set()
    return {
        f for f in inbox_dir.glob("*.txt")
        if not f.name.startswith(".")
    }

def run_dispatch():
    """Run `company.py dispatch` as a subprocess."""
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"\n[{now}] New task detected -> running dispatch...", flush=True)
    result = subprocess.run(
        [sys.executable, "-X", "utf8", str(COMPANY_PY), "dispatch"],
        cwd=str(AGENTS_DIR),
        text=True,
    )
    if result.returncode != 0:
        print(f"[Warning] dispatch exited with code {result.returncode}", flush=True)

# ────────────────────────────
def check_once(known_files: dict[Path, set[Path]]) -> tuple[bool, dict[Path, set[Path]]]:
    """
    Check every inbox for new files.
    Returns: (whether a new file was found, updated known_files)
    """
    new_found = False
    for inbox_dir in INBOX_DIRS:
        current = get_txt_files(inbox_dir)
        prev    = known_files.get(inbox_dir, None)

        if prev is None:
            # First scan: only record existing files (do not run anything)
            known_files[inbox_dir] = current
            if current:
                print(f"  📂 {inbox_dir.name}/ — recorded {len(current)} existing file(s)", flush=True)
            continue

        new_files = current - prev
        if new_files:
            for f in sorted(new_files):
                print(f"  📄 New file: {inbox_dir.name}/{f.name}", flush=True)
            new_found = True
            known_files[inbox_dir] = current

    return new_found, known_files

# ────────────────────────────
def main():
    parser = argparse.ArgumentParser(description="Inbox watcher daemon")
    parser.add_argument("--interval", type=int, default=DEFAULT_INTERVAL,
                        help=f"check interval in seconds (default: {DEFAULT_INTERVAL})")
    parser.add_argument("--once", action="store_true",
                        help="check once and exit (for testing)")
    args = parser.parse_args()

    # Create the watched folders
    for d in INBOX_DIRS:
        d.mkdir(parents=True, exist_ok=True)

    print("=" * 60)
    print("  👁  AI Virtual Company — inbox watcher daemon")
    print(f"  Check interval: {args.interval} s")
    print("  Watching:")
    for d in INBOX_DIRS:
        print(f"    - {d}")
    print("  Stop: Ctrl+C")
    print("=" * 60, flush=True)

    # --once mode
    if args.once:
        known: dict[Path, set[Path]] = {}
        # First scan (record only)
        check_once(known)
        # Run dispatch unconditionally (this is a test mode)
        print("\n[Test mode] Forcing a dispatch run...")
        run_dispatch()
        return

    # Continuous watching
    known: dict[Path, set[Path]] = {}
    try:
        while True:
            new_found, known = check_once(known)
            if new_found:
                run_dispatch()
                # Re-read the file lists after dispatch
                for inbox_dir in INBOX_DIRS:
                    known[inbox_dir] = get_txt_files(inbox_dir)

            time.sleep(args.interval)

    except KeyboardInterrupt:
        print("\n\nWatcher stopped.")

# ────────────────────────────
if __name__ == "__main__":
    main()
