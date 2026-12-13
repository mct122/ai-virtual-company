"""ui/demo-data/ must match what scripts/build_demo_data.py generates from the sources."""
import filecmp
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_demo_data  # noqa: E402


def test_demo_data_is_up_to_date(tmp_path):
    out = tmp_path / "demo-data"
    expected = build_demo_data.build(out)
    committed = ROOT / "ui" / "demo-data"
    actual = sorted(p.relative_to(committed) for p in committed.rglob("*") if p.is_file())
    assert actual == expected, "Run: python scripts/build_demo_data.py"
    for rel in expected:
        assert filecmp.cmp(out / rel, committed / rel, shallow=False), f"stale: {rel}"


def test_demo_data_is_fictional_and_secret_free():
    committed = ROOT / "ui" / "demo-data"
    for p in committed.rglob("*"):
        if p.is_file():
            text = p.read_text(encoding="utf-8")
            assert "sk-ant" not in text
            assert "ANTHROPIC_API_KEY" not in text
