"""Copy the fictional demo data in sample_data/ into the runtime folders.

Existing files are never overwritten, so this is safe to run more than once.
Usage: python scripts/seed_demo.py
"""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAMPLE = ROOT / "sample_data"


def main() -> None:
    copied = 0
    for src in SAMPLE.rglob("*"):
        if not src.is_file():
            continue
        dst = ROOT / src.relative_to(SAMPLE)
        if dst.exists():
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        copied += 1
        print(f"  + {dst.relative_to(ROOT)}")
    print(f"Seeded {copied} file(s) from sample_data/.")


if __name__ == "__main__":
    main()
