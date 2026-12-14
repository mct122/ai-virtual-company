"""
RTM (Requirements Traceability Matrix) management.
projects/<project>/rtm.json is the single source of truth.
Agents in every phase read and write the RTM through this module.
"""
import json
from pathlib import Path
from datetime import datetime, timezone
from typing import Literal

PROJECTS_DIR = Path(__file__).parent.parent.parent / "projects"

# RTM status values
RTMStatus = Literal["PENDING", "DESIGNED", "IMPLEMENTED", "TESTED", "ACCEPTED"]

# Schema of one rtm.json entry
EMPTY_ENTRY = {
    "requirement_id": "",
    "title": "",
    "description": "",
    "priority": "Must",       # Must / Should / Could
    "phase": "Phase1",
    "traceability": {
        "basic_design_id": "",      # filled in Phase 2
        "detail_design_id": "",     # filled in Phase 2
        "implementation_refs": [],  # filled in Phase 3
        "test_case_ids": [],        # filled in Phase 4
    },
    "status": "PENDING",
    "updated_at": "",
}

def _rtm_path(project_name: str) -> Path:
    return PROJECTS_DIR / project_name / "rtm.json"

def load_rtm(project_name: str) -> list[dict]:
    """Load the RTM; an empty list when it does not exist."""
    path = _rtm_path(project_name)
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8"))

def _save_rtm(project_name: str, rtm: list[dict]) -> None:
    """Write the RTM atomically."""
    path = _rtm_path(project_name)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(rtm, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)

def init_rtm(project_name: str, requirements: list[dict]) -> list[dict]:
    """
    Phase 1: create the initial RTM from the requirements.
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
    """Phase 2: record design IDs in the RTM."""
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
    """Phase 3: record implementation file paths in the RTM."""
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
    """Phase 4: record test case IDs in the RTM."""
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
    """Mark a requirement ACCEPTED after UAT."""
    rtm = load_rtm(project_name)
    for entry in rtm:
        if entry["requirement_id"] == req_id:
            entry["status"] = "ACCEPTED"
            entry["updated_at"] = datetime.now(timezone.utc).isoformat()
            _save_rtm(project_name, rtm)
            return True
    return False

# ─── Checkers (detect design, implementation and test gaps) ───

def check_design_gaps(project_name: str) -> list[str]:
    """
    Design gaps: REQ-IDs whose detail_design_id is empty.
    Called by the Checker agent.
    """
    rtm = load_rtm(project_name)
    return [
        e["requirement_id"] for e in rtm
        if not e["traceability"]["detail_design_id"]
    ]

def check_implementation_gaps(project_name: str) -> list[str]:
    """Implementation gaps: REQ-IDs with no implementation_refs."""
    rtm = load_rtm(project_name)
    return [
        e["requirement_id"] for e in rtm
        if not e["traceability"]["implementation_refs"]
    ]

def check_test_gaps(project_name: str) -> list[str]:
    """Test gaps: REQ-IDs with no test_case_ids."""
    rtm = load_rtm(project_name)
    return [
        e["requirement_id"] for e in rtm
        if not e["traceability"]["test_case_ids"]
    ]

def is_ready_for_release(project_name: str) -> tuple[bool, list[str]]:
    """
    Release check: every REQ-ID must have test_case_ids.
    Returns: (ok, [open REQ-IDs])
    """
    gaps = check_test_gaps(project_name)
    return (len(gaps) == 0, gaps)

def generate_rtm_report(project_name: str) -> str:
    """A Markdown RTM report for humans."""
    rtm = load_rtm(project_name)
    lines = [f"# RTM report: {project_name}", ""]
    lines.append("| REQ-ID | Title | Priority | Design | Implementation | Test | Status |")
    lines.append("|--------|-------|----------|--------|----------------|------|--------|")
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
