"""
RTM（要件トレーサビリティマトリックス）管理モジュール
projects/[案件名]/rtm.json を唯一の真実として管理する。
全フェーズのエージェントはこのモジュールを通じてRTMを読み書きする。
"""
import json
from pathlib import Path
from datetime import datetime, timezone
from typing import Literal

PROJECTS_DIR = Path(__file__).parent.parent.parent / "projects"

# RTMのステータス定義
RTMStatus = Literal["PENDING", "DESIGNED", "IMPLEMENTED", "TESTED", "ACCEPTED"]

# rtm.jsonの1エントリのスキーマ
EMPTY_ENTRY = {
    "requirement_id": "",
    "title": "",
    "description": "",
    "priority": "Must",       # Must / Should / Could
    "phase": "Phase1",
    "traceability": {
        "basic_design_id": "",      # Phase2で埋める
        "detail_design_id": "",     # Phase2で埋める
        "implementation_refs": [],  # Phase3で埋める
        "test_case_ids": [],        # Phase4で埋める
    },
    "status": "PENDING",
    "updated_at": "",
}

def _rtm_path(project_name: str) -> Path:
    return PROJECTS_DIR / project_name / "rtm.json"

def load_rtm(project_name: str) -> list[dict]:
    """RTMを読み込む。存在しない場合は空リストを返す。"""
    path = _rtm_path(project_name)
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8"))

def _save_rtm(project_name: str, rtm: list[dict]) -> None:
    """RTMをアトミックに書き込む。"""
    path = _rtm_path(project_name)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(rtm, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)

def init_rtm(project_name: str, requirements: list[dict]) -> list[dict]:
    """
    Phase1: 要件定義からRTMの初期版を生成する。
    requirements: [{"id": "REQ-001", "title": "...", "description": "...", "priority": "Must"}, ...]
    """
    now = datetime.now(timezone.utc).isoformat()
    rtm = []
    for req in requirements:
        entry = dict(EMPTY_ENTRY)
        entry["requirement_id"] = req["id"]
        entry["title"] = req["title"]
        entry["description"] = req.get("description", "")
        entry["priority"] = req.get("priority", "Must")
        entry["traceability"] = {
            "basic_design_id": "",
            "detail_design_id": "",
            "implementation_refs": [],
            "test_case_ids": [],
        }
        entry["updated_at"] = now
        rtm.append(entry)
    _save_rtm(project_name, rtm)
    return rtm

def update_design(project_name: str, req_id: str,
                  basic_design_id: str = "", detail_design_id: str = "") -> bool:
    """Phase2: 設計IDをRTMに追記する。"""
    rtm = load_rtm(project_name)
    for entry in rtm:
        if entry["requirement_id"] == req_id:
            if basic_design_id:
                entry["traceability"]["basic_design_id"] = basic_design_id
            if detail_design_id:
                entry["traceability"]["detail_design_id"] = detail_design_id
            entry["status"] = "DESIGNED"
            entry["updated_at"] = datetime.now(timezone.utc).isoformat()
            _save_rtm(project_name, rtm)
            return True
    return False

def update_implementation(project_name: str, req_id: str, file_refs: list[str]) -> bool:
    """Phase3: 実装ファイルのパスをRTMに追記する。"""
    rtm = load_rtm(project_name)
    for entry in rtm:
        if entry["requirement_id"] == req_id:
            existing = entry["traceability"]["implementation_refs"]
            for ref in file_refs:
                if ref not in existing:
                    existing.append(ref)
            entry["status"] = "IMPLEMENTED"
            entry["updated_at"] = datetime.now(timezone.utc).isoformat()
            _save_rtm(project_name, rtm)
            return True
    return False

def update_test(project_name: str, req_id: str, test_ids: list[str]) -> bool:
    """Phase4: テストケースIDをRTMに追記する。"""
    rtm = load_rtm(project_name)
    for entry in rtm:
        if entry["requirement_id"] == req_id:
            existing = entry["traceability"]["test_case_ids"]
            for tid in test_ids:
                if tid not in existing:
                    existing.append(tid)
            entry["status"] = "TESTED"
            entry["updated_at"] = datetime.now(timezone.utc).isoformat()
            _save_rtm(project_name, rtm)
            return True
    return False

def accept(project_name: str, req_id: str) -> bool:
    """UAT通過後に ACCEPTED に更新する。"""
    rtm = load_rtm(project_name)
    for entry in rtm:
        if entry["requirement_id"] == req_id:
            entry["status"] = "ACCEPTED"
            entry["updated_at"] = datetime.now(timezone.utc).isoformat()
            _save_rtm(project_name, rtm)
            return True
    return False

# ─── Checker関数群（設計漏れ・過剰設計・テスト漏れの検知）───

def check_design_gaps(project_name: str) -> list[str]:
    """
    設計漏れ検知: detail_design_idが空のREQ-IDを返す。
    Checkerエージェントが呼び出す。
    """
    rtm = load_rtm(project_name)
    return [
        e["requirement_id"] for e in rtm
        if not e["traceability"]["detail_design_id"]
    ]

def check_implementation_gaps(project_name: str) -> list[str]:
    """実装漏れ検知: implementation_refsが空のREQ-IDを返す。"""
    rtm = load_rtm(project_name)
    return [
        e["requirement_id"] for e in rtm
        if not e["traceability"]["implementation_refs"]
    ]

def check_test_gaps(project_name: str) -> list[str]:
    """テスト漏れ検知: test_case_idsが空のREQ-IDを返す。"""
    rtm = load_rtm(project_name)
    return [
        e["requirement_id"] for e in rtm
        if not e["traceability"]["test_case_ids"]
    ]

def is_ready_for_release(project_name: str) -> tuple[bool, list[str]]:
    """
    リリース可否判定: 全REQ-IDのtest_case_idsが埋まっているか確認。
    Returns: (ok, [未完了のREQ-IDリスト])
    """
    gaps = check_test_gaps(project_name)
    return (len(gaps) == 0, gaps)

def generate_rtm_report(project_name: str) -> str:
    """RTMのMarkdownレポートを生成する（人間確認用）。"""
    rtm = load_rtm(project_name)
    lines = [f"# RTMレポート: {project_name}", ""]
    lines.append("| REQ-ID | タイトル | 優先度 | 設計 | 実装 | テスト | ステータス |")
    lines.append("|--------|---------|-------|------|------|--------|-----------|")
    for e in rtm:
        t = e["traceability"]
        design = "OK" if t["detail_design_id"] else "NG"
        impl   = "OK" if t["implementation_refs"] else "NG"
        test   = "OK" if t["test_case_ids"] else "NG"
        lines.append(
            f"| {e['requirement_id']} | {e['title']} | {e['priority']} "
            f"| {design} | {impl} | {test} | {e['status']} |"
        )
    return "\n".join(lines)
