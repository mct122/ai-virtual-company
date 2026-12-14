"""Unit tests: context.py (memory scoring, reflection, relationships, prompt building),
roster.py, and scripts/seed_demo.py + build_demo_data.py + eval_board_meeting.py helpers.
All writes go to tmp_path; the eval script's real-API path is exercised only with a mocked SDK."""
import json
import os
import runpy
import sys
import time
from datetime import date, timedelta
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT))

import context  # noqa: E402
import roster  # noqa: E402


@pytest.fixture
def ctx(tmp_path, monkeypatch):
    agents = tmp_path / "company" / "agents"
    for name, value in {
        "FEEDBACK_DIR": agents / "feedback", "MEMORY_DIR": agents / "memory",
        "REFLECTION_DIR": agents / "reflection", "RELATIONSHIPS_FILE": agents / "state" / "relationships.json",
        "CEO_PREF_FILE": agents / "memory" / "ceo_preferences.md",
    }.items():
        monkeypatch.setattr(context, name, value)
    monkeypatch.setattr(context, "__file__", str(agents / "context.py"))
    agents.mkdir(parents=True)
    return agents


# ── context.py ───────────────────────────────────────────────────────────────

def test_feedback_parse_handles_bad_dates_and_old_format(ctx):
    """UT-PY-098: unparsable dates get days_old=999; empty/legacy feedback files are returned as-is."""
    entries = context._parse_feedback_entries("## 2026-13-45\n- bad date\n## 2026-01-01\n\n")
    assert entries == [{"date": "2026-13-45", "body": "- bad date", "days_old": 999}]
    context.FEEDBACK_DIR.mkdir()
    (context.FEEDBACK_DIR / "Sam.md").write_text("   ", encoding="utf-8")
    assert context.load_agent_feedback("Sam") == ""
    (context.FEEDBACK_DIR / "Sam.md").write_text("昔の形式のメモ", encoding="utf-8")
    assert context.load_agent_feedback("Sam") == "昔の形式のメモ"


def test_feedback_top_n_prefers_recent_and_returns_date_order(ctx):
    """UT-PY-099: only the top-N scored feedback entries are injected, re-sorted by date."""
    today = date.today()
    text = "".join(f"## {(today - timedelta(days=d)).isoformat()}\n- 教訓{d}\n" for d in (400, 300, 1, 0))
    context.FEEDBACK_DIR.mkdir()
    (context.FEEDBACK_DIR / "Sam.md").write_text(text, encoding="utf-8")
    out = context.load_agent_feedback("Sam", top_n=2)
    assert "教訓0" in out and "教訓1" in out and "教訓400" not in out
    assert out.index("教訓1") < out.index("教訓0")


def test_reflection_task_count(ctx):
    """UT-PY-100: task count since last reflection counts completions newer than the reflection file; a malformed completed_at no longer zeroes the count (bug fix)."""
    state = ctx / "state"
    state.mkdir()
    stack = {"tasks": {
        "a": {"agent": "Alex", "status": "done", "completed_at": "2020-01-01 00:00:00"},
        "b": {"agent": "Alex", "status": "done", "completed_at": "2999-01-01 00:00:00"},
        "c": {"agent": "Alex", "status": "done", "completed_at": "garbage"},
        "d": {"agent": "Sam", "status": "done"}, "e": {"agent": "Alex", "status": "running"}}}
    (state / "task_stack.json").write_text(json.dumps(stack), encoding="utf-8")
    assert context.get_reflection_task_count("Alex") == 3   # no reflection yet → all done tasks
    context.save_reflection("Alex", ["x"])
    assert context.get_reflection_task_count("Alex") == 1   # only the far-future completion
    (state / "task_stack.json").write_text("bad", encoding="utf-8")
    assert context.get_reflection_task_count("Alex") == 0


def test_relationships_and_trusted_colleagues(ctx):
    """UT-PY-101: collaboration is symmetric, self-pairs ignored, top colleagues filtered to roster."""
    context.record_collaboration("Alex", "Alex")
    assert context._load_relationships() == {}
    for _ in range(3):
        context.record_collaboration("Alex", "Kai")
    context.record_collaboration("Alex", "Sam")
    rel = context._load_relationships()
    rel["Alex"]["Ghost"] = 99
    context._save_relationships(rel)
    assert context.get_trusted_colleagues("Alex") == [("Kai", 3), ("Sam", 1)]
    assert context._load_relationships()["Kai"]["Alex"] == 3
    out = context.build_relationship_context("Alex")
    assert "- Kai (Infrastructure): 3 tasks done together" in out
    assert context.build_relationship_context("Riley") == ""


def test_ceo_memory_roundtrip(ctx):
    """UT-PY-102: CEO memory is empty until an entry is saved, then contains dated bullet lines."""
    assert context.load_ceo_memory() == ""
    context.save_ceo_memory_entry("返答は短く")
    assert "- 返答は短く" in context.load_ceo_memory()


def test_build_agent_system_includes_all_sections(ctx):
    """UT-PY-103: system prompt = persona + values + roster + colleagues + feedback + reflection + CEO memory + extra."""
    context.record_collaboration("Sam", "Jordan")
    context.save_agent_feedback("Sam", "数字を入れる", "前回の提案")
    context.save_ceo_memory_entry("コスト意識")
    context.save_reflection("Sam", ["顧客の言葉で書く"])
    s = context.build_agent_system("Sam", extra="EXTRA")
    for part in ("You are Sam", "code of conduct for all staff", "Staff roster", "Trusted colleagues", "数字を入れる",
                 "(context: 前回の提案)", "顧客の言葉で書く", "コスト意識", "EXTRA"):
        assert part in s, part
    assert "PM orchestrator" not in s


def test_build_agent_system_uses_latest_reflection(ctx, monkeypatch):
    """UT-PY-104: with several reflections appended, the newest one is injected (bug fix: used to pick the oldest)."""
    context.save_reflection("Sam", ["古い洞察"])
    context.save_reflection("Sam", ["新しい洞察"])
    s = context.build_agent_system("Sam")
    assert "新しい洞察" in s and "古い洞察" not in s


def test_pm_orchestrator_context(ctx, tmp_path, monkeypatch):
    """UT-PY-105: PM prompts carry RTM gap counts for a project, a placeholder without project, and survive RTM errors."""
    import rtm
    monkeypatch.setattr(rtm, "PROJECTS_DIR", tmp_path / "projects")
    rtm.init_rtm("p", [{"id": "REQ-001", "title": "a"}, {"id": "REQ-002", "title": "b"}])
    rtm.update_design("p", "REQ-001", "BD", "DD")
    out = context._build_pm_orchestrator_context("p")
    assert "Total requirements: 2" in out and "Design gaps: 1" in out
    assert "No project specified" in context._build_pm_orchestrator_context(None)
    assert "PM orchestrator" in context.build_agent_system("Morgan", project_name="p")

    def boom(name):
        raise RuntimeError("corrupt rtm")
    monkeypatch.setattr(rtm, "load_rtm", boom)
    assert "No RTM yet" in context._build_pm_orchestrator_context("p")


def test_roster_integrity():
    """UT-PY-106: every agent has full_name/department/system_prompt and every department has an emoji."""
    for key, a in roster.AGENTS.items():
        assert {"full_name", "department", "system_prompt"} <= set(a)
        assert a["system_prompt"].startswith(f"You are {key}, ")
        assert a["department"] in roster.DEPT_EMOJI


def test_roster_main_prints_headcount(capsys):
    """UT-PY-107: running roster.py prints the headcount per department."""
    runpy.run_path(str(ROOT / "company" / "agents" / "roster.py"), run_name="__main__")
    out = capsys.readouterr().out
    assert f"Staff: {len(roster.AGENTS)}" in out and "QA: 2" in out


# ── scripts ───────────────────────────────────────────────────────────────────

def test_seed_demo_copies_without_overwriting(tmp_path, monkeypatch, capsys):
    """UT-PY-108: seed_demo copies sample_data into the root, never overwriting existing files."""
    import seed_demo
    sample = tmp_path / "sample_data"
    (sample / "channels").mkdir(parents=True)
    (sample / "channels" / "channels.json").write_text("[1]", encoding="utf-8")
    (sample / "inbox").mkdir()
    (sample / "inbox" / "a.txt").write_text("new", encoding="utf-8")
    (tmp_path / "inbox").mkdir()
    (tmp_path / "inbox" / "a.txt").write_text("mine", encoding="utf-8")
    monkeypatch.setattr(seed_demo, "ROOT", tmp_path)
    monkeypatch.setattr(seed_demo, "SAMPLE", sample)
    seed_demo.main()
    assert (tmp_path / "channels" / "channels.json").read_text(encoding="utf-8") == "[1]"
    assert (tmp_path / "inbox" / "a.txt").read_text(encoding="utf-8") == "mine"
    assert "Seeded 1 file(s)" in capsys.readouterr().out
    seed_demo.main()
    assert "Seeded 0 file(s)" in capsys.readouterr().out


def test_build_demo_data_rebuilds_cleanly(tmp_path):
    """UT-PY-109: build_demo_data wipes stale output and writes sources + placeholder dirs."""
    import build_demo_data
    out = tmp_path / "demo"
    out.mkdir()
    (out / "stale.txt").write_text("x", encoding="utf-8")
    files = build_demo_data.build(out)
    assert not (out / "stale.txt").exists()
    assert Path("company/agents/roster.py") in files and (out / "inbox" / "processed" / ".gitkeep").exists()


def test_build_demo_data_recorded_meeting_is_verbatim(tmp_path):
    """UT-PY-126: the recorded meeting copies a real eval_local.py run's text unchanged, with its run facts."""
    import json
    import build_demo_data
    run_dir = tmp_path / "eval" / "local" / "run1"
    run_dir.mkdir(parents=True)
    keys = ["coo_opening", "cto_opinion", "cmo_opinion", "cfo_opinion", "final_plan", "wbs"]
    outputs = {k: f"**{k}**\n  text that stops mid-" for k in keys}
    (run_dir / "p0-r0-board.json").write_text(json.dumps({
        "instruction": "Do X.", "model": "m:7b", "date": "2026-12-14T10:49:55+00:00", "latency_s": 61.4,
        "calls": 6, "prompt_tokens": 10, "completion_tokens": 20, "outputs": outputs}), encoding="utf-8")
    (run_dir / "summary.json").write_text(json.dumps({"max_tokens": 700}), encoding="utf-8")
    orig_root = build_demo_data.ROOT
    build_demo_data.ROOT = tmp_path
    try:
        s = build_demo_data.recorded_scenario("rec-x", run_dir / "p0-r0-board.json")
    finally:
        build_demo_data.ROOT = orig_root
    assert [st["role"] for st in s["steps"]] == ["COO", "CTO", "CMO", "CFO", "COO", "PM"]
    assert [st["content_en"] for st in s["steps"]] == [outputs[k] for k in keys]
    assert all(st["content"] == st["content_en"] for st in s["steps"])
    assert s["instruction_en"] == s["instruction"] == "Do X."
    assert s["_note_en"] == "Recorded from a real run on m:7b (local, 2026-12-14) — unedited."
    assert s["recorded"] == {
        "model": "m:7b", "provider": "Ollama", "date": "2026-12-14",
        "hardware": build_demo_data.RECORDED_HARDWARE[0], "hardware_en": build_demo_data.RECORDED_HARDWARE[1],
        "latency_s": 61.4, "calls": 6, "prompt_tokens": 10, "completion_tokens": 20, "max_tokens": 700,
        "source": "eval/local/run1/p0-r0-board.json"}
    # The real build writes it as board/recorded.json.
    out = tmp_path / "demo"
    assert Path("board/recorded.json") in build_demo_data.build(out)
    data = json.loads((out / "board" / "recorded.json").read_text(encoding="utf-8"))
    assert [sc["id"] for sc in data["scenarios"]] == ["recorded-saas-costs", "recorded-saas-costs-cap700"]


def test_build_demo_data_recordings_main_run_first_with_cap_notes():
    """UT-PY-134: the main recording is the 1,500-token run, the 700-token first run follows with its cut-off note; labels default to the main one's."""
    import inspect
    import build_demo_data
    ids = [r[0] for r in build_demo_data.RECORDED]
    runs = [r[1].name for r in build_demo_data.RECORDED]
    assert ids == ["recorded-saas-costs", "recorded-saas-costs-cap700"]
    assert runs == ["2026-12-14T131922Z", "2026-12-14T104955Z"]
    assert build_demo_data.RECORDED[1][4][1] == "First run, 700-token cap — some answers cut off."
    assert inspect.signature(build_demo_data.recorded_scenario).parameters["label"].default == build_demo_data.RECORDED[0][3]
    first = build_demo_data.recorded_scenario("x", build_demo_data.RECORDED[1][1] / "p1-r0-board.json",
                                              build_demo_data.RECORDED[1][3], build_demo_data.RECORDED[1][4])
    assert first["recorded"]["max_tokens"] == 700 and first["recorded"]["cap_note_en"].startswith("First run")
    main = build_demo_data.recorded_scenario("y", build_demo_data.RECORDED[0][1] / "p1-r0-board.json")
    assert main["recorded"]["max_tokens"] == 1500 and "cap_note" not in main["recorded"]
    assert (main["recorded"]["latency_s"], main["recorded"]["calls"]) == (1291.82, 6)


# eval_board_meeting: real-call adapter with a mocked SDK, env-file loader, failure capture, CLI

def test_eval_real_call_agent_with_mocked_sdk(monkeypatch):
    """UT-PY-110: the eval's SDK adapter records model, cost and token usage from mocked SDK messages."""
    import anyio
    import claude_agent_sdk
    from claude_agent_sdk import AssistantMessage, ResultMessage
    import eval_board_meeting as ev

    async def fake_query(prompt, options):
        yield AssistantMessage(content=[], model="claude-haiku-4-5")
        yield ResultMessage(subtype="success", duration_ms=5, duration_api_ms=4, is_error=False, num_turns=1,
                            session_id="s", total_cost_usd=0.002, result="案",
                            usage={"input_tokens": 10, "cache_read_input_tokens": 5, "output_tokens": 7})
    monkeypatch.setattr(claude_agent_sdk, "query", fake_query)
    meter = ev.Meter()
    call = ev.make_real_call_agent(meter)
    assert anyio.run(call, "coo", "議題") == "案"
    c = meter.calls[0]
    assert (c["model"], c["input_tokens"], c["output_tokens"], c["cost_usd"]) == ("claude-haiku-4-5", 15, 7, 0.002)


def test_eval_load_env_file_only_reads_api_key(tmp_path, monkeypatch):
    """UT-PY-111: load_env_file sets only ANTHROPIC_API_KEY (quotes stripped), ignoring comments/other keys (fake values)."""
    import eval_board_meeting as ev
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("OTHER_FAKE", raising=False)
    f = tmp_path / "fake.env"
    f.write_text('# ANTHROPIC_API_KEY=commented\nOTHER_FAKE=1\nANTHROPIC_API_KEY="fake-value"\n', encoding="utf-8")
    ev.load_env_file(f)
    assert os.environ["ANTHROPIC_API_KEY"] == "fake-value" and "OTHER_FAKE" not in os.environ


def test_eval_records_failed_runs(monkeypatch):
    """UT-PY-112: a board meeting that raises is recorded as an invalid run with its error, not hidden."""
    import agents.board_meeting as board
    import eval_board_meeting as ev

    async def broken(agent_key, prompt):
        raise RuntimeError("agent exploded")
    monkeypatch.setattr(ev, "make_fake_call_agent", lambda meter: broken)
    result = ev.run(repeats=1, budget=3.0, dry_run=True)
    assert result["summary"]["valid_runs"] == 0
    assert all("agent exploded" in r["error"] for r in result["runs"])
    assert board.call_agent is not broken  # original restored


def test_eval_main_dry_run_and_missing_key(tmp_path, monkeypatch, capsys):
    """UT-PY-113: CLI --dry-run writes results/report under ROOT (tmp); a real run without a key exits."""
    import eval_board_meeting as ev
    monkeypatch.setattr(ev, "ROOT", tmp_path)
    monkeypatch.setattr(sys, "argv", ["eval", "--dry-run", "--repeats", "1"])
    ev.main()
    assert list((tmp_path / "eval" / "results").glob("*-dry.json")) and (tmp_path / "eval" / "REPORT-dry.md").exists()
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    empty_env = tmp_path / "empty.env"
    empty_env.write_text("", encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["eval", "--env-file", str(empty_env)])
    with pytest.raises(SystemExit):
        ev.main()
