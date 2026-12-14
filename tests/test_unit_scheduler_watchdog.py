"""Unit tests: company/agents/scheduler.py and watchdog.py.

subprocess.run is faked (no child processes), time is frozen, and the infinite
loops are exited by making the sleep call raise KeyboardInterrupt.
"""
import sys
from datetime import datetime as real_datetime
from types import SimpleNamespace

import pytest
import schedule

import scheduler
import watchdog


class FrozenDateTime(real_datetime):
    frozen = real_datetime(2026, 12, 14, 8, 30, 0)

    @classmethod
    def now(cls, tz=None):
        return cls.frozen


@pytest.fixture
def runs(monkeypatch):
    calls = []

    def fake_run(cmd, **kw):
        calls.append((cmd, kw))
        return SimpleNamespace(returncode=calls_rc[0])
    calls_rc = [0]
    monkeypatch.setattr(scheduler.subprocess, "run", fake_run)  # same module object for watchdog
    return SimpleNamespace(calls=calls, rc=calls_rc)


@pytest.fixture(autouse=True)
def _clear_schedule():
    schedule.clear()
    yield
    schedule.clear()


# ── scheduler ─────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("now,run_time,expected", [
    (real_datetime(2026, 12, 14, 8, 30), "09:00", "Next stand-up: 2026-12-14 09:00 (in 0h 30m)"),
    (real_datetime(2026, 12, 14, 9, 0), "09:00", "Next stand-up: 2026-12-15 09:00 (in 24h 0m)"),
    (real_datetime(2026, 12, 14, 23, 59), "00:01", "Next stand-up: 2026-12-15 00:01 (in 0h 2m)"),
])
def test_print_status_next_run_time(monkeypatch, capsys, now, run_time, expected):
    """UT-PY-087: next standup is today if still ahead, otherwise tomorrow (incl. exactly-now and midnight wrap)."""
    monkeypatch.setattr(FrozenDateTime, "frozen", now)
    monkeypatch.setattr(scheduler, "datetime", FrozenDateTime)
    scheduler.print_status(run_time, 15)
    out = capsys.readouterr().out
    assert expected in out and "every 15 min" in out


def test_scheduler_run_standup_invokes_script(runs, capsys):
    """UT-PY-088: run_standup spawns standup.py with -X utf8 in the agents folder and warns on non-zero exit."""
    scheduler.run_standup()
    cmd, kw = runs.calls[0]
    assert cmd[1:3] == ["-X", "utf8"] and cmd[-1].endswith("standup.py")
    assert kw["cwd"] == str(scheduler.STANDUP_SCRIPT.parent)
    runs.rc[0] = 2
    scheduler.run_standup()
    assert "exited with code 2" in capsys.readouterr().out


def test_scheduler_run_dispatch_only_when_inbox_has_tasks(runs, monkeypatch, tmp_path, capsys):
    """UT-PY-089: dispatch is skipped when inboxes are empty/missing and run (with exit-code warning) when a .txt exists."""
    agents_dir = tmp_path / "company" / "agents"
    agents_dir.mkdir(parents=True)
    monkeypatch.setattr(scheduler, "COMPANY_PY", agents_dir / "company.py")
    scheduler.run_dispatch()
    assert runs.calls == []
    (agents_dir / "inbox").mkdir()
    (agents_dir / "inbox" / "note.md").write_text("x", encoding="utf-8")
    scheduler.run_dispatch()
    assert runs.calls == []
    pinbox = tmp_path / "projects" / "_inbox"
    pinbox.mkdir(parents=True)
    (pinbox / "t.txt").write_text("x", encoding="utf-8")
    runs.rc[0] = 1
    scheduler.run_dispatch()
    assert runs.calls[0][0][-1] == "dispatch" and "exited with code 1" in capsys.readouterr().out


def test_scheduler_main_now_and_dispatch_now(monkeypatch):
    """UT-PY-090: --now runs the standup once; --dispatch-now runs dispatch once; neither enters the loop."""
    seen = []
    monkeypatch.setattr(scheduler, "run_standup", lambda: seen.append("standup"))
    monkeypatch.setattr(scheduler, "run_dispatch", lambda: seen.append("dispatch"))
    monkeypatch.setattr(sys, "argv", ["scheduler.py", "--now"])
    scheduler.main()
    monkeypatch.setattr(sys, "argv", ["scheduler.py", "--dispatch-now"])
    scheduler.main()
    assert seen == ["standup", "dispatch"]


def test_scheduler_main_rejects_bad_time(monkeypatch):
    """UT-PY-091: an invalid --time exits with status 1 before scheduling anything."""
    monkeypatch.setattr(sys, "argv", ["scheduler.py", "--time", "25:99"])
    with pytest.raises(SystemExit) as e:
        scheduler.main()
    assert e.value.code == 1 and schedule.get_jobs() == []


def test_scheduler_main_registers_jobs_and_loop_stops_on_ctrl_c(monkeypatch, capsys):
    """UT-PY-092: main registers the daily standup + interval dispatch, runs dispatch once, loop exits on Ctrl+C."""
    seen = []
    monkeypatch.setattr(scheduler, "run_dispatch", lambda: seen.append("dispatch"))
    monkeypatch.setattr(scheduler.schedule, "run_pending", lambda: seen.append("pending"))

    def stop(_s):
        raise KeyboardInterrupt
    monkeypatch.setattr(scheduler.time, "sleep", stop)
    monkeypatch.setattr(sys, "argv", ["scheduler.py", "--time", "07:45", "--dispatch-interval", "5"])
    scheduler.main()
    jobs = schedule.get_jobs()
    assert len(jobs) == 2
    assert {str(j.at_time) for j in jobs if j.unit == "days"} == {"07:45:00"}
    assert [j.interval for j in jobs if j.unit == "minutes"] == [5]
    assert seen == ["dispatch", "pending"] and "stopped" in capsys.readouterr().out


# ── watchdog ──────────────────────────────────────────────────────────────────

@pytest.fixture
def inboxes(tmp_path, monkeypatch):
    dirs = [tmp_path / "inbox", tmp_path / "agents_inbox", tmp_path / "projects_inbox"]
    monkeypatch.setattr(watchdog, "INBOX_DIRS", dirs)
    return dirs


def test_get_txt_files_filters(inboxes):
    """UT-PY-093: only visible .txt files are returned; a missing folder yields an empty set."""
    d = inboxes[0]
    assert watchdog.get_txt_files(d) == set()
    d.mkdir()
    for name in ("a.txt", ".hidden.txt", "README.md"):
        (d / name).write_text("x", encoding="utf-8")
    assert {f.name for f in watchdog.get_txt_files(d)} == {"a.txt"}


def test_check_once_first_scan_records_then_detects_new(inboxes):
    """UT-PY-094: first scan only records existing files; later scans report only newly added .txt files."""
    inboxes[0].mkdir()
    (inboxes[0] / "old.txt").write_text("x", encoding="utf-8")
    found, known = watchdog.check_once({})
    assert found is False and {f.name for f in known[inboxes[0]]} == {"old.txt"}
    found, known = watchdog.check_once(known)
    assert found is False
    (inboxes[0] / "new.txt").write_text("x", encoding="utf-8")
    found, known = watchdog.check_once(known)
    assert found is True and {f.name for f in known[inboxes[0]]} == {"old.txt", "new.txt"}


def test_watchdog_run_dispatch(runs, capsys):
    """UT-PY-095: watchdog.run_dispatch spawns `company.py dispatch` and warns on non-zero exit."""
    watchdog.run_dispatch()
    assert runs.calls[0][0][-2:] == [str(watchdog.COMPANY_PY), "dispatch"]
    runs.rc[0] = 3
    watchdog.run_dispatch()
    assert "exited with code 3" in capsys.readouterr().out


def test_watchdog_main_once(inboxes, monkeypatch):
    """UT-PY-096: --once creates the inbox folders, scans once and forces one dispatch."""
    seen = []
    monkeypatch.setattr(watchdog, "run_dispatch", lambda: seen.append(1))
    monkeypatch.setattr(sys, "argv", ["watchdog.py", "--once"])
    watchdog.main()
    assert seen == [1] and all(d.is_dir() for d in inboxes)


def test_watchdog_main_loop_dispatches_on_new_file(inboxes, monkeypatch, capsys):
    """UT-PY-097: the monitor loop dispatches when a file appears between polls and stops on Ctrl+C."""
    seen = []
    ticks = iter([lambda: (inboxes[1] / "t.txt").write_text("x", encoding="utf-8"), None])

    def fake_sleep(_s):
        action = next(ticks)
        if action is None:
            raise KeyboardInterrupt
        action()
    monkeypatch.setattr(watchdog, "run_dispatch", lambda: seen.append("dispatch"))
    monkeypatch.setattr(watchdog.time, "sleep", fake_sleep)
    monkeypatch.setattr(sys, "argv", ["watchdog.py", "--interval", "1"])
    watchdog.main()
    assert seen == ["dispatch"] and "stopped" in capsys.readouterr().out
