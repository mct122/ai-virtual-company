"""COMPANY_LANG switch: English personas by default, the Japanese originals with COMPANY_LANG=ja."""
import runpy
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import lang  # noqa: E402
import roster  # noqa: E402
import roster_ja  # noqa: E402


@pytest.mark.parametrize("value,expected", [(None, "en"), ("ja", "ja"), (" JA ", "ja"), ("en", "en"), ("fr", "en")])
def test_current_lang(monkeypatch, value, expected):
    """UT-PY-115: COMPANY_LANG is read case-insensitively; anything but 'ja' means English."""
    if value is None:
        monkeypatch.delenv("COMPANY_LANG", raising=False)
    else:
        monkeypatch.setenv("COMPANY_LANG", value)
    assert lang.current_lang() == expected
    assert lang.is_ja() is (expected == "ja")


def test_dept_label_follows_language(monkeypatch):
    """UT-PY-116: department labels are English by default and Japanese with COMPANY_LANG=ja."""
    monkeypatch.delenv("COMPANY_LANG", raising=False)
    assert roster.dept_label("開発") == "Engineering"
    assert roster.dept_label("Unknown") == "Unknown"
    monkeypatch.setenv("COMPANY_LANG", "ja")
    assert roster.dept_label("開発") == "開発"


def test_roster_keeps_ui_data_identifiers():
    """UT-PY-117: the roster keeps the Japanese department keys and names the UI parses."""
    """full_name / department stay the Japanese identifiers parsed by ui/lib/roster.ts."""
    assert set(roster.DEPARTMENT_EN) == set(roster.DEPT_EMOJI)
    for key, agent in roster.AGENTS.items():
        assert agent["department"] in roster.DEPARTMENT_EN
        assert agent["full_name"].startswith(f"{key}（")
        assert key in roster_ja.PROMPT_PARTS_JA


def test_roster_uses_japanese_prompts_with_company_lang_ja(monkeypatch):
    """UT-PY-118: with COMPANY_LANG=ja staff prompts are the Japanese originals."""
    monkeypatch.setenv("COMPANY_LANG", "ja")
    ns = runpy.run_path(str(ROOT / "company" / "agents" / "roster.py"))
    for key, agent in ns["AGENTS"].items():
        assert agent["system_prompt"] == roster_ja.prompt_ja(key)
        assert agent["system_prompt"].startswith(f"あなたは{key}。")


def test_board_personas_switch(monkeypatch):
    """UT-PY-119: board personas switch between the English cast and the Japanese originals."""
    monkeypatch.delenv("COMPANY_LANG", raising=False)
    en = runpy.run_path(str(ROOT / "agents" / "personas.py"))["AGENTS"]
    assert en["coo"]["name"] == "Graham Whitaker (COO)" and en["coo"]["personality"].startswith("You are")
    monkeypatch.setenv("COMPANY_LANG", "ja")
    ja = runpy.run_path(str(ROOT / "agents" / "personas.py"))["AGENTS"]
    assert ja["coo"]["name"] == "田中 誠一（COO）"
    assert set(ja) == set(en)
    for key in en:
        assert set(ja[key]) == set(en[key])
