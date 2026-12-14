"""Build ui/demo-data/: the read-only data the UI serves in demo mode (DEMO_MODE=true).

Sources (all fictional): sample_data/, projects/maple-bakery/ and the staff roster, plus board
meetings recorded from real local-model runs (eval/local/, the agents' text kept verbatim), which the
replay offers next to the pre-written scenarios (board/recorded.json).
Run this after changing any of them; tests/test_demo_data.py fails if it is stale.
Usage: python scripts/build_demo_data.py [output_dir]
"""
import json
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

# The recorded meetings: prompt p1 (cut SaaS costs by 20%) of the real qwen2.5:7b-instruct runs on
# 2026-12-14. Their text is copied as the model wrote it: nothing is rewritten or translated.
# First the main run (1,500-token cap, the COO's final plan is complete), then the first run
# (700-token cap), kept for the record because several of its answers stop at the cap.
# Each entry: (scenario id, run folder, file, label JA/EN, note on the token cap JA/EN).
RECORDED = [
    ("recorded-saas-costs", ROOT / "eval" / "local" / "2026-12-14T131922Z", "p1-r0-board.json",
     ("SaaS の費用を 20% 削る（実録・qwen2.5 7B）", "Cut SaaS costs by 20% (recorded · qwen2.5 7B)"),
     ("各回答の上限は 1,500 トークンでした。COO の最終方針は上限内で書き終わっています。",
      "Each answer was capped at 1,500 tokens; the COO's final plan finished within it.")),
    ("recorded-saas-costs-cap700", ROOT / "eval" / "local" / "2026-12-14T104955Z", "p1-r0-board.json",
     ("SaaS の費用を 20% 削る（初回・上限 700 トークン）", "Cut SaaS costs by 20% (first run · 700-token cap)"),
     ("初回の実行（上限 700 トークン）のため、途中で切れている回答があります。",
      "First run, 700-token cap — some answers cut off.")),
]
# Hardware of those runs, as documented with its results in README.md ("Run it on a free local model").
RECORDED_HARDWARE = ("ノート PC の CPU（Intel i7-1280P、GPU なし）", "a laptop CPU (Intel i7-1280P, no GPU)")

# Output key -> (role, name JA, name EN, phase JA, phase EN), in meeting order. Names are the personas'.
RECORDED_STEPS = [
    ("coo_opening", "COO", "田中 誠一（COO）", "Seiichi Tanaka (COO)", "議題設定", "Agenda"),
    ("cto_opinion", "CTO", "鈴木 拓也（CTO）", "Takuya Suzuki (CTO)", "意見（並列）", "Opinions (in parallel)"),
    ("cmo_opinion", "CMO", "佐藤 美咲（CMO）", "Misaki Sato (CMO)", "意見（並列）", "Opinions (in parallel)"),
    ("cfo_opinion", "CFO", "山田 健一（CFO）", "Kenichi Yamada (CFO)", "意見（並列）", "Opinions (in parallel)"),
    ("final_plan", "COO", "田中 誠一（COO）", "Seiichi Tanaka (COO)", "最終方針", "Final decision"),
    ("wbs", "PM", "高橋 大輔（PM）", "Daisuke Takahashi (PM)", "WBS（作業分解）", "WBS (work breakdown)"),
]


def recorded_scenario(scenario_id: str, run_file: Path, label: tuple[str, str] = RECORDED[0][3],
                      cap_note: tuple[str, str] | None = None) -> dict:
    """One replay scenario from a real eval_local.py board run, with the agents' text verbatim.

    The run was in English, so the Japanese fields carry the same English text (labelled as such
    in the UI); only the labels around it are translated.
    """
    run = json.loads(run_file.read_text(encoding="utf-8"))
    summary = json.loads((run_file.parent / "summary.json").read_text(encoding="utf-8"))
    outputs = run["outputs"]
    model, date = run["model"], run["date"][:10]
    steps = []
    for key, role, name, name_en, phase, phase_en in RECORDED_STEPS:
        text = outputs[key]
        steps.append({"role": role, "name": name, "name_en": name_en, "phase": phase, "phase_en": phase_en,
                      "content": text, "content_en": text})
    return {
        "id": scenario_id,
        "label": label[0],
        "label_en": label[1],
        "_note": f"{model}（ローカル、{date}）による実際の実行の記録です。無編集。",
        "_note_en": f"Recorded from a real run on {model} (local, {date}) — unedited.",
        "instruction": run["instruction"],
        "instruction_en": run["instruction"],
        "recorded": {
            "model": model,
            "provider": "Ollama",
            "date": date,
            "hardware": RECORDED_HARDWARE[0],
            "hardware_en": RECORDED_HARDWARE[1],
            "latency_s": run["latency_s"],
            "calls": run["calls"],
            "prompt_tokens": run["prompt_tokens"],
            "completion_tokens": run["completion_tokens"],
            "max_tokens": summary["max_tokens"],
            **({"cap_note": cap_note[0], "cap_note_en": cap_note[1]} if cap_note else {}),
            "source": run_file.relative_to(ROOT).as_posix(),
        },
        "steps": steps,
    }


def write_recorded(out: Path) -> Path:
    """Write board/recorded.json (the recorded meetings) into the demo data; returns its relative path."""
    rel = Path("board") / "recorded.json"
    data = {
        "_note": "実際のモデル実行を記録した取締役会議です（無編集）。",
        "_note_en": "Board meetings recorded from real model runs (unedited).",
        "scenarios": [recorded_scenario(sid, run / name, label, cap_note)
                      for sid, run, name, label, cap_note in RECORDED],
    }
    (out / rel).parent.mkdir(parents=True, exist_ok=True)
    (out / rel).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    return rel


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
    written.append(write_recorded(out))
    return sorted(written)


if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT
    files = build(out)
    print(f"Wrote {len(files)} file(s) to {out}")
