"""Build ui/demo-data/: the read-only data the UI serves in demo mode (DEMO_MODE=true).

Sources (all fictional): sample_data/, projects/maple-bakery/ and the staff roster.
Run this after changing any of them; tests/test_demo_data.py fails if it is stale.
Usage: python scripts/build_demo_data.py [output_dir]
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / "ui" / "demo-data"

SOURCES = [
    (ROOT / "sample_data", Path(".")),
    (ROOT / "projects" / "maple-bakery", Path("projects") / "maple-bakery"),
    (ROOT / "company" / "agents" / "roster.py", Path("company") / "agents" / "roster.py"),
]


def build(out: Path) -> list[Path]:
    if out.exists():
        shutil.rmtree(out)
    written = []
    for src, rel in SOURCES:
        files = [src] if src.is_file() else sorted(p for p in src.rglob("*") if p.is_file())
        for f in files:
            dst = out / rel / (f.relative_to(src) if src.is_dir() else "")
            if src.is_file():
                dst = out / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, dst)
            written.append(dst.relative_to(out))
    # Empty dirs the UI expects to exist.
    for d in ["inbox/processed", "company/agents/dm", "escalations/urgent"]:
        (out / d).mkdir(parents=True, exist_ok=True)
        (out / d / ".gitkeep").write_text("", encoding="utf-8")
        written.append(Path(d) / ".gitkeep")
    return sorted(written)


if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT
    files = build(out)
    print(f"Wrote {len(files)} file(s) to {out}")
