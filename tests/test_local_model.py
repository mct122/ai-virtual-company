"""Local model provider (agents/llm_provider.py) and the local evaluation (scripts/eval_local.py).

Every test talks to a tiny fake OpenAI-compatible server on 127.0.0.1 started in a thread,
or to nothing at all. No Ollama, no model download, no paid API.
"""
import json
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import anyio
import pytest
from claude_agent_sdk import ResultMessage

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))
import agents.board_meeting as board  # noqa: E402
from agents import llm_provider as lp  # noqa: E402
import eval_local as ev  # noqa: E402

MODEL = "fake-model:1b"
GOOD_PLAN = ("1. Engineering builds the booking package in 2 weeks\n"
             "2. Marketing runs a $500 campaign for local shops\n"
             "3. Finance sets the price and tracks costs monthly\n"
             "4. Research lists 20 target shops\n"
             "5. QA tests the booking flow before launch\n"
             "Risk: slow sign-ups. Mitigation: discount for the first 3 shops.")


class FakeOllama:
    """OpenAI-compatible fake: GET /models, POST /chat/completions. `mode` picks the behaviour."""

    def __init__(self):
        self.mode, self.delay, self.requests, self.active, self.max_active = "ok", 0.0, [], 0, 0
        self.judge_reply = '{"actions": 2, "owners": 2, "numbers": 1, "risks": 2, "fit": 1, "comment": "ok"}'
        self.replies: list[str] = []  # queued replies, used first (one per request)
        fake = self
        lock = threading.Lock()

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _send(self, code, body: bytes):
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                try:
                    self.wfile.write(body)
                except OSError:  # client gave up (timeout test)
                    pass

            def do_GET(self):
                if self.path.endswith("/models"):
                    self._send(200, json.dumps({"object": "list", "data": [{"id": MODEL}]}).encode())
                else:
                    self._send(404, b'{"error": "not found"}')

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                with lock:
                    fake.requests.append({"path": self.path, "body": body})
                    fake.active += 1
                    fake.max_active = max(fake.max_active, fake.active)
                try:
                    time.sleep(fake.delay)
                    if fake.mode == "badjson":
                        return self._send(200, b"<html>not json")
                    if fake.mode == "shape":
                        return self._send(200, b'{"choices": []}')
                    if fake.mode == "404":
                        return self._send(404, b'{"error": "model \\"x\\" not found, try pulling it first"}')
                    if fake.mode == "500":
                        return self._send(500, b'{"error": "boom"}')
                    system = body["messages"][0]["content"]
                    if fake.replies:
                        text = fake.replies.pop(0)
                    else:
                        text = fake.judge_reply if system == ev.JUDGE_SYSTEM else GOOD_PLAN
                    self._send(200, json.dumps({
                        "id": "x", "object": "chat.completion", "model": body["model"],
                        "choices": [{"index": 0, "message": {"role": "assistant", "content": text},
                                     "finish_reason": "stop"}],
                        "usage": {"prompt_tokens": 11, "completion_tokens": 7, "total_tokens": 18},
                    }).encode())
                finally:
                    with lock:
                        fake.active -= 1

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/v1"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def fake_server(monkeypatch):
    srv = FakeOllama()
    monkeypatch.setenv("OLLAMA_BASE_URL", srv.url)
    monkeypatch.setenv("OLLAMA_MODEL", MODEL)
    monkeypatch.setenv("OLLAMA_TIMEOUT", "5")
    yield srv
    srv.close()


def free_port_url():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return f"http://127.0.0.1:{port}/v1"


# ── unit ──────────────────────────────────────────────────────────────────────

def test_provider_default_and_switch(monkeypatch):
    """UT-PY-120: LLM_PROVIDER defaults to claude, accepts ollama in any case, rejects unknown names."""
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    assert lp.provider() == "claude"
    monkeypatch.setenv("LLM_PROVIDER", " Ollama ")
    assert lp.provider() == "ollama"
    monkeypatch.setenv("LLM_PROVIDER", "gpt")
    with pytest.raises(ValueError, match="not supported"):
        lp.provider()


def test_ollama_settings_defaults_and_env(monkeypatch):
    """UT-PY-121: defaults localhost:11434/v1, qwen2.5:7b-instruct, 600 s timeout, 700 max tokens; env overrides."""
    for k in ("OLLAMA_BASE_URL", "OLLAMA_MODEL", "OLLAMA_TIMEOUT", "OLLAMA_MAX_TOKENS"):
        monkeypatch.delenv(k, raising=False)
    assert lp.ollama_settings() == ("http://localhost:11434/v1", "qwen2.5:7b-instruct", 600.0)
    assert lp.max_tokens() == 700
    monkeypatch.setenv("OLLAMA_MAX_TOKENS", "256")
    assert lp.max_tokens() == 256
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://box:1234/v1/")
    monkeypatch.setenv("OLLAMA_MODEL", "llama3.1:8b")
    monkeypatch.setenv("OLLAMA_TIMEOUT", "12.5")
    assert lp.ollama_settings() == ("http://box:1234/v1", "llama3.1:8b", 12.5)


def test_rule_score_rewards_complete_plans():
    """UT-PY-122: rule rubric gives a complete plan 10/10 and an empty one 0; absurd % caps numbers at 1."""
    instr = "Next month we want to start selling a booking package for local shops."
    good = ev.rule_score(GOOD_PLAN + "\nNext month: start selling the booking package.", instr)
    assert good == {"actions": 2, "owners": 2, "numbers": 2, "risks": 2, "fit": 2, "total": 10}
    assert ev.rule_score("", instr)["total"] == 0
    weird = ev.rule_score("1. Grow sales 500% in 2 weeks\n2. Marketing does it", instr)
    assert weird["numbers"] == 1 and weird["actions"] == 1 and weird["owners"] == 1
    assert set(ev.CRITERIA) <= set(good)


def test_rule_score_fit_requires_prompt_numbers():
    """UT-PY-123: fit drops to 1 when a number from the instruction (e.g. 20%) is missing from the plan."""
    instr = "We want to cut our monthly SaaS tool costs by 20%."
    keeps = ev.rule_score("Cut monthly SaaS tool costs by 20% first.", instr)
    loses = ev.rule_score("Cut monthly SaaS tool costs by a lot.", instr)
    assert keeps["fit"] == 2 and loses["fit"] == 1
    assert ev.rule_score("Unrelated text.", instr)["fit"] == 0


def test_parse_judge_variants():
    """UT-PY-124: judge JSON is found inside extra text, clamped to 0-2; missing keys or junk -> None."""
    full = '{"actions": 2, "owners": 1, "numbers": 0, "risks": 5, "fit": -1, "comment": "fine"}'
    s = ev.parse_judge("Sure! ```json\n" + full + "\n```")
    assert s["risks"] == 2 and s["fit"] == 0 and s["total"] == 5 and s["comment"] == "fine"
    assert ev.parse_judge("no json here") is None
    assert ev.parse_judge("{not json}") is None
    assert ev.parse_judge('{"actions": 1}') is None
    assert ev.parse_judge('{"actions": "x", "owners": 1, "numbers": 1, "risks": 1, "fit": 1}') is None
    assert ev.parse_judge("[1, 2]") is None
    assert "actions" in ev.judge_prompt("plan", "instr") and "plan" in ev.judge_prompt("plan", "instr")


def test_rubric_doc_matches_code():
    """UT-PY-125: docs/eval-rubric.md documents every criterion key the code scores."""
    doc = (ROOT / "docs" / "eval-rubric.md").read_text(encoding="utf-8")
    for c in ev.CRITERIA:
        assert f"`{c}`" in doc, c
    assert "0–2" in doc and "max" in doc.lower()


# ── integration: adapter against the fake server ──────────────────────────────

def test_ollama_chat_success(fake_server, monkeypatch):
    """IT-PY-045: POST /chat/completions with system=persona, user=instruction, stream false, max_tokens; text and usage returned."""
    monkeypatch.delenv("OLLAMA_MAX_TOKENS", raising=False)
    r = lp.ollama_chat("You are the CTO.", "Plan Q1")
    assert r.text == GOOD_PLAN and r.model == MODEL
    assert (r.prompt_tokens, r.completion_tokens) == (11, 7) and r.duration_s >= 0
    req = fake_server.requests[-1]
    assert req["path"] == "/v1/chat/completions"
    assert req["body"] == {"model": MODEL, "stream": False, "max_tokens": 700, "messages": [
        {"role": "system", "content": "You are the CTO."}, {"role": "user", "content": "Plan Q1"}]}
    lp.ollama_chat("s", "u", max_tokens_out=99)
    assert fake_server.requests[-1]["body"]["max_tokens"] == 99


def test_ollama_chat_server_down():
    """IT-PY-046: nothing listening -> LocalModelError telling the user to start Ollama and pull the model."""
    with pytest.raises(lp.LocalModelError, match="Start Ollama and pull the model: ollama pull m:1b"):
        lp.ollama_chat("s", "u", base_url=free_port_url(), model="m:1b", timeout=5)


def test_ollama_chat_bad_json_and_bad_shape(fake_server):
    """IT-PY-047: non-JSON body or a body without choices -> LocalModelError, never a KeyError."""
    fake_server.mode = "badjson"
    with pytest.raises(lp.LocalModelError, match="valid JSON"):
        lp.ollama_chat("s", "u")
    fake_server.mode = "shape"
    with pytest.raises(lp.LocalModelError, match="Unexpected response shape"):
        lp.ollama_chat("s", "u")


def test_ollama_chat_timeout(fake_server):
    """IT-PY-048: a server slower than the timeout -> LocalModelError mentioning the timeout."""
    fake_server.delay = 1.0
    t0 = time.perf_counter()
    with pytest.raises(lp.LocalModelError, match="did not answer within 0.2s"):
        lp.ollama_chat("s", "u", timeout=0.2)
    assert time.perf_counter() - t0 < 1.0


def test_ollama_chat_http_errors(fake_server):
    """IT-PY-049: 404 (model not pulled) -> pull hint; other HTTP errors -> status and body in the message."""
    fake_server.mode = "404"
    with pytest.raises(lp.LocalModelError, match=f"ollama pull {MODEL}"):
        lp.ollama_chat("s", "u")
    fake_server.mode = "500"
    with pytest.raises(lp.LocalModelError, match="HTTP 500.*boom"):
        lp.ollama_chat("s", "u")


def test_urlerror_wrapping_a_timeout(monkeypatch):
    """IT-PY-050: a connect-phase timeout (URLError(reason=timeout)) is reported as a timeout too."""
    import urllib.error

    def boom(*a, **k):
        raise urllib.error.URLError(TimeoutError("timed out"))
    monkeypatch.setattr(lp.urllib.request, "urlopen", boom)
    with pytest.raises(lp.LocalModelError, match="did not answer within 3s"):
        lp.ollama_chat("s", "u", base_url="http://127.0.0.1:9/v1", model="m", timeout=3)


def test_check_server(fake_server):
    """IT-PY-051: check_server passes when the model is listed, names the pull command when it is not."""
    lp.check_server()
    with pytest.raises(lp.LocalModelError, match="ollama pull other:7b"):
        lp.check_server(model="other:7b")
    with pytest.raises(lp.LocalModelError, match="Cannot reach"):
        lp.check_server(base_url=free_port_url(), model=MODEL)


def test_provider_switch_in_call_agent(fake_server, monkeypatch):
    """IT-PY-052: LLM_PROVIDER=ollama sends call_agent to the local server (persona as system); default uses the SDK."""
    async def sdk_query(prompt, options):
        yield ResultMessage(subtype="success", duration_ms=1, duration_api_ms=1, is_error=False,
                            num_turns=1, session_id="s", result="from claude")
    monkeypatch.setattr(board, "query", sdk_query)

    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    assert anyio.run(board.call_agent, "cto", "q") == GOOD_PLAN
    assert fake_server.requests[-1]["body"]["messages"][0]["content"] == board.AGENTS["cto"]["personality"]

    n = len(fake_server.requests)
    monkeypatch.delenv("LLM_PROVIDER")
    assert anyio.run(board.call_agent, "cto", "q") == "from claude"
    assert len(fake_server.requests) == n  # the local server was not called


def test_board_meeting_on_local_model_runs_execs_in_parallel(fake_server, monkeypatch):
    """IT-PY-053: full board meeting over the fake local server: 6 calls, CTO/CMO/CFO in flight at the same time."""
    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    fake_server.delay = 0.2
    log = anyio.run(board.board_meeting, "Plan Q1")
    assert len(fake_server.requests) == 6
    assert fake_server.max_active == 3
    assert log["final_plan"] == GOOD_PLAN and log["wbs"] == GOOD_PLAN


# ── integration: the evaluation script ────────────────────────────────────────

def test_eval_local_dry_run_makes_no_network_calls(tmp_path, monkeypatch):
    """IT-PY-054: --dry-run writes LOCAL_REPORT-dry.md and raw JSON per run under local/ without any HTTP call."""
    def no_network(*a, **k):
        raise AssertionError("dry run must not open a connection")
    monkeypatch.setattr(lp.urllib.request, "urlopen", no_network)
    result = ev.main(["--dry-run", "--out-dir", str(tmp_path)])
    assert len(result["rows"]) == 6 and all(r["error"] is None for r in result["rows"])
    report = (tmp_path / "LOCAL_REPORT-dry.md").read_text(encoding="utf-8")
    assert "DRY RUN" in report and "| single |" in report and "| board |" in report
    runs = list((tmp_path / "local").glob("*-dry/*.json"))
    assert len(runs) == 7  # 3 prompts x 2 variants + summary.json


def test_eval_local_full_run_against_fake_server(fake_server, tmp_path):
    """IT-PY-055: real code path against the fake server: per-prompt scores, latency, tokens in LOCAL_REPORT.md; raw JSON has every agent output and no local paths."""
    result = ev.main(["--base-url", fake_server.url, "--model", MODEL, "--out-dir", str(tmp_path), "--max-tokens", "123"])
    assert all(r["body"]["max_tokens"] == 123 for r in fake_server.requests)
    s = result["summary"]
    assert s["single"]["ok"] == 3 and s["board"]["ok"] == 3
    assert s["single"]["judge_mean"] == 8 and s["board"]["rule_mean"] is not None
    board_row = next(r for r in result["rows"] if r["variant"] == "board")
    assert board_row["calls"] == 6 and board_row["prompt_tokens"] == 66 and board_row["completion_tokens"] == 42
    assert board_row["models"] == [MODEL]
    report = (tmp_path / "LOCAL_REPORT.md").read_text(encoding="utf-8")
    assert "real run, local model" in report and f"`{MODEL}`" in report
    raw = json.loads(next((tmp_path / "local").glob("*/p0-r0-board.json")).read_text(encoding="utf-8"))
    assert raw["outputs"]["cto_opinion"] == GOOD_PLAN and raw["variant"] == "board" and raw["instruction"]
    summary = json.loads(next((tmp_path / "local").glob("*/summary.json")).read_text(encoding="utf-8"))
    assert summary["max_tokens"] == 123 and "rows" not in summary
    dumped = "".join(f.read_text(encoding="utf-8") for f in (tmp_path / "local").rglob("*.json"))
    for secret in (str(tmp_path), str(Path.home())):
        assert secret not in dumped and json.dumps(secret)[1:-1] not in dumped
    assert report.count("| board |") == 5 and "66 / 42" in report  # summary, criteria, 3 prompts


def test_eval_local_preflight_and_failure_paths(fake_server, tmp_path, monkeypatch):
    """IT-PY-056: server down -> clear exit before any run; failing calls and a bad judge reply are recorded, not raised."""
    with pytest.raises(SystemExit, match="Local model not ready.*ollama pull"):
        ev.main(["--base-url", free_port_url(), "--model", MODEL, "--out-dir", str(tmp_path)])

    fake_server.judge_reply = "I think it is good."
    rows = ev.evaluate(lambda s, u: lp.ollama_chat(s, u), instructions=["Plan Q1"])
    assert all(r["judge"] is None and "unparseable" in r["judge_error"] for r in rows)

    fake_server.mode = "500"
    rows = ev.evaluate(lambda s, u: lp.ollama_chat(s, u), instructions=["Plan Q1"], judge=False)
    assert all("HTTP 500" in r["error"] and r["rule"] is None for r in rows)
    summary = ev.summarise(rows)
    assert summary["board"]["ok"] == 0 and summary["board"]["rule_mean"] is None
    result = {"date": "d", "dry_run": False, "model": MODEL, "base_url": "u", "judge": False, "repeats": 1,
              "instructions": ["Plan Q1"], "run_id": "x", "summary": summary, "rows": rows}
    ev.write_report(result, tmp_path / "r.md")
    assert "HTTP 500" in (tmp_path / "r.md").read_text(encoding="utf-8")

    def judge_down(system, user):
        raise lp.LocalModelError("gone")
    assert ev.judge_score(judge_down, "p", "i") == (None, "gone")
    assert ev._tokens([]) == (None, None)
    group = ExceptionGroup("tg", [lp.LocalModelError("cto down"), lp.LocalModelError("cfo down")])
    assert ev.error_text(group) == "LocalModelError: cto down; LocalModelError: cfo down"


# ── staff agent on the local model (agent_runner, STAFF_LOCAL_DEPTS) ──────────

import agent_runner as ar  # noqa: E402
import local_runner  # noqa: E402
import task_log  # noqa: E402
import run_local_staff as rls  # noqa: E402


@pytest.fixture
def no_sdk(monkeypatch, tmp_path):
    """Task logs into tmp_path; the Claude Agent SDK must not be called on the local path."""
    monkeypatch.setattr(task_log, "LOG_BASE", tmp_path / "logs" / "tasks")
    monkeypatch.setattr(task_log, "PROJECTS_DIR", tmp_path / "projects")
    calls = []

    async def fake_query(prompt, options):
        calls.append(options)
        yield ResultMessage(subtype="success", duration_ms=1, duration_api_ms=1, is_error=False,
                            num_turns=1, session_id="s", total_cost_usd=0.01, result="ok")
    monkeypatch.setattr(ar, "query", fake_query)
    return calls


def test_local_depts_parsing(monkeypatch):
    """UT-PY-135: STAFF_LOCAL_DEPTS takes department keys or folder names; unset is empty; a department that needs tools is refused."""
    monkeypatch.delenv("STAFF_LOCAL_DEPTS", raising=False)
    assert ar.local_depts() == set()
    for value in ("経理", "finance", " Finance , ", "経理,finance"):
        monkeypatch.setenv("STAFF_LOCAL_DEPTS", value)
        assert ar.local_depts() == {"経理"}
    for bad in ("開発", "marketing", "経理,QA"):
        monkeypatch.setenv("STAFF_LOCAL_DEPTS", bad)
        with pytest.raises(ValueError, match="cannot run on the local model; allowed: 経理 \\(finance\\)"):
            ar.local_depts()


def test_local_system_prompt_has_rules_and_text_only_note(ws, monkeypatch, tmp_path):
    """UT-PY-136: the local prompt is the staff prompt + company/finance/CLAUDE.md + the text-only note; without a rules file the rules section is left out."""
    s = ar.build_local_system("Reese")
    assert s.startswith("You are Reese, the Finance Assistant")
    assert "[Your department's rules]\n# Finance Department" in s and s.endswith(ar.LOCAL_SYSTEM_EXTRA)
    assert "You have no tools" in ar.LOCAL_SYSTEM_EXTRA
    monkeypatch.setattr(local_runner, "COMPANY_DIR", tmp_path / "nowhere")
    s2 = ar.build_local_system("Reese")
    assert "[Your department's rules]" not in s2 and s2.endswith(ar.LOCAL_SYSTEM_EXTRA)


def test_local_staff_task_runs_on_fake_server(ws, fake_server, no_sdk, monkeypatch):
    """IT-PY-058: with STAFF_LOCAL_DEPTS=finance a Finance task goes to the OpenAI-compatible server (one call, no tools, no SDK); text, tokens, model and prompt are returned and logged."""
    monkeypatch.setenv("STAFF_LOCAL_DEPTS", "finance")
    r = ar.run_agent_task("Reese", "Total these 3 fictional expenses.", task_id="T9")
    assert no_sdk == [] and len(fake_server.requests) == 1
    body = fake_server.requests[0]["body"]
    assert body["model"] == MODEL and "tools" not in body
    assert body["messages"][0]["content"] == r.system_prompt == ar.build_local_system("Reese")
    assert body["messages"][1] == {"role": "user", "content": "Total these 3 fictional expenses."}
    assert r.full_text == GOOD_PLAN and not r.is_error and r.tool_calls == [] and r.changed_files == []
    assert r.model == MODEL and r.total_cost_usd == 0.0
    assert r.usage["prompt_tokens"] == 11 and r.usage["completion_tokens"] == 7 and r.usage["duration_s"] >= 0
    log = r.log_path.read_text(encoding="utf-8")
    assert f"| Model | {MODEL} (local, text only) |" in log and "| Task ID | T9 |" in log and "✅ Done" in log


def test_other_departments_stay_on_the_sdk_and_errors_are_recorded(ws, fake_server, no_sdk, monkeypatch):
    """IT-PY-059: other departments still use the Agent SDK while Finance is local; a down server becomes an error result, not an exception."""
    monkeypatch.setenv("STAFF_LOCAL_DEPTS", "経理")
    ar.run_agent_task("Riley", "research")
    assert len(no_sdk) == 1 and fake_server.requests == []
    monkeypatch.setenv("OLLAMA_BASE_URL", free_port_url())
    r = ar.run_agent_task("Parker", "monthly check")
    assert r.is_error and r.full_text.startswith("[Local model error: Cannot reach the local model server")
    assert r.usage == {} and "❌ Error" in r.log_path.read_text(encoding="utf-8")
    monkeypatch.delenv("STAFF_LOCAL_DEPTS")
    ar.run_agent_task("Reese", "monthly check")
    assert len(no_sdk) == 2  # opt-in only: unset means Claude


def test_run_local_staff_reference_and_task():
    """UT-PY-137: the fictional task gives the model 12 expense ids and descriptions and the 4 category names, but no amounts, budgets or hidden categories; the reference totals and over-budget amounts are computed."""
    task = rls.task_text()
    assert all(f"\n{i}. " in task for i in range(1, 13)) and "¥" not in task and "30000" not in task
    assert '"Software", "Travel", "Office supplies", "Marketing"' in task
    assert "Taxi from the station to a client office" in task and "4800" not in task
    assert [e["amount"] for e in rls.expenses()][:2] == [4800, 8600] and "category" not in rls.expenses()[0]
    ref = rls.reference()
    assert ref["totals"] == {"Software": 33300, "Travel": 26900, "Office supplies": 16100, "Marketing": 53000}
    assert ref["over_budget"] == {"Software": 3300, "Office supplies": 1100, "Marketing": 3000}
    assert ref["grand_total"] == 129300 and len(ref["categories"]) == 12


def test_run_local_staff_dry_run_and_fake_server(ws, fake_server, no_sdk, tmp_path, monkeypatch):
    """IT-PY-060: --dry-run records a canned JSON reply without HTTP; a run against the fake server records the prompts, raw replies, parsed categories, code-computed report, comparison with the reference, latency and tokens, no local paths; the env is restored."""
    monkeypatch.delenv("STAFF_LOCAL_DEPTS", raising=False)
    dry = json.loads(rls.main(["--dry-run", "--out-dir", str(tmp_path / "out")]).read_text(encoding="utf-8"))
    assert dry["dry_run"] and dry["attempts"][0]["reply"] == rls.CANNED_REPLY and fake_server.requests == []
    assert dry["comparison_to_reference"] == {"category_accuracy": "12/12", "uncategorized_items": 0,
                                              "wrong_within_budget_calls": [], "false_overruns": [],
                                              "totals_match_reference": True}
    # the fake model leaves out expense 10 and calls expense 9 "Transport"
    labels = [{"id": i, "category": cat} for i, (_, _, cat) in enumerate(rls.EXPENSES, 1) if i != 10]
    labels[8]["category"] = "Transport"
    fake_server.replies = ["Here you go: not json", json.dumps({"assignments": labels})]
    real_path = rls.main(["--out-dir", str(tmp_path / "out")])
    real = json.loads(real_path.read_text(encoding="utf-8"))
    assert real_path.name == "run.json" and not real["dry_run"] and real["classification_ok"]
    assert [a["error"] is None for a in real["attempts"]] == [False, True]
    assert real["attempts"][0]["reply"] == "Here you go: not json" and real["calls"] == 2
    assert real["model"] == MODEL and real["prompt_tokens"] == 22 and real["completion_tokens"] == 14
    assert real["task"] == rls.task_text() and real["system_prompt"].endswith(ar.EXPENSE_SYSTEM_EXTRA)
    assert len(real["parsed_categories"]) == 10 and "Check: categorized ¥116,000 + uncategorized ¥13,300" in real["report"]
    cmp = real["comparison_to_reference"]
    assert cmp["category_accuracy"] == "10/12" and cmp["uncategorized_items"] == 2
    assert cmp["wrong_within_budget_calls"] == ["Software"] and cmp["false_overruns"] == []
    assert real["reference"] == rls.reference() and real["latency_s"] is not None and no_sdk == []
    dumped = real_path.read_text(encoding="utf-8")
    for secret in (str(tmp_path), str(Path.home())):
        assert secret not in dumped and json.dumps(secret)[1:-1] not in dumped
    assert "STAFF_LOCAL_DEPTS" not in __import__("os").environ and local_runner._llm_provider.__name__ == "_llm_provider"
    monkeypatch.setenv("STAFF_LOCAL_DEPTS", "finance")
    rls.main(["--dry-run", "--out-dir", str(tmp_path / "out")])
    assert __import__("os").environ["STAFF_LOCAL_DEPTS"] == "finance"
