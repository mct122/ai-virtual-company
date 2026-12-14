"""Projects: kickoff of a new project channel, tasks.md scan, status board, task runs.

projects/<id>/ holds brief.md, tasks.md ("- [ ] task @Owner #priority") and
members.json; the UI reads the same files.
"""
import json
import re
import time
from datetime import date

import config
from llm import call_agent, extract_json, stream_text
from messaging import write_channel_reply
from roster import AGENTS, DEPT_EMOJI, dept_label
from routing import agent_workload, resolve_agent
from storage import StateManager, write_json

PRIORITY_LABEL = {"high": "🔴 high", "medium": "🟡 medium", "low": "🟢 low"}
STATUS_ICON = {"pending": "●", "in_progress": "🔄", "done": "✅"}

KICKOFF_INSTRUCTION = "Kick off the new project"


# ── kickoff ───────────────────────────────────────────────────────────────────

def _kickoff_prompt(channel_id: str, overview: str) -> str:
    workload = agent_workload()
    load_str = "\n".join(
        f"  - {k} ({dept_label(AGENTS[k]['department'])}): on {v} project(s)"
        for k, v in sorted(workload.items(), key=lambda x: x[1])
    )
    agent_profiles = "\n".join(f"  - {k} ({dept_label(v['department'])})" for k, v in AGENTS.items())
    return (
        f"{KICKOFF_INSTRUCTION} \"{channel_id}\".\n\n"
        f"[Overview from the CEO]\n{overview}\n\n"
        f"[Staff and current workload (prefer people with less load)]\n{load_str}\n\n"
        f"[Staff profiles]\n{agent_profiles}\n\n"
        f"Put together the best team for this project:\n"
        f"- one PM for this project (does not have to be Morgan)\n"
        f"- 2-4 members (roles fitted to the project)\n"
        f"- each person's first concrete task\n\n"
        f"Reply with this JSON only (no explanation):\n"
        f'{{"brief":"project summary in 2-3 sentences",'
        f'"milestones":["milestone 1","milestone 2","milestone 3"],'
        f'"project_pm":"PM staff name",'
        f'"members":[{{"agent":"staff name","role":"role in this project","first_task":"first concrete task (one sentence)"}}]}}'
    )


def _write_project_files(proj_dir, channel_id, brief_text, milestones, pm_key, members_info, all_members):
    brief_md = f"# {channel_id}\n\n{brief_text}\n\n"
    brief_md += "## Milestones\n" + "\n".join(f"- {m}" for m in milestones) + "\n\n"
    brief_md += f"## Team\n- PM: {pm_key}\n"
    for m in members_info:
        brief_md += f"- {m['agent']}: {m.get('role','')}\n"
    (proj_dir / "brief.md").write_text(brief_md, encoding="utf-8")

    tasks_lines = [f"# {channel_id} task list\n"]
    for m in members_info:
        tasks_lines.append(f"- [ ] {m.get('first_task','Initial research')} @{m['agent']} #medium")
    (proj_dir / "tasks.md").write_text("\n".join(tasks_lines), encoding="utf-8")

    (proj_dir / "members.json").write_text(
        json.dumps(all_members, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def run_project_kickoff(client, channel_id: str, overview: str):
    """When the CEO posts a project overview: build the team, split roles and tasks, and get everyone started."""
    proj_dir = config.PROJECTS_DIR / channel_id
    proj_dir.mkdir(parents=True, exist_ok=True)

    print(f"\n🚀 [{channel_id}] Project kickoff", flush=True)

    # The PM (Morgan) chooses the team.
    try:
        pm_resp = stream_text(client, AGENTS["Morgan"]["system_prompt"],
                              _kickoff_prompt(channel_id, overview), max_tokens=900)
    except Exception as e:
        print(f"  [Kickoff failed: {e}]")
        return

    try:
        plan = extract_json(pm_resp)
        if plan is None:
            raise ValueError("no JSON found")
    except Exception:
        print(f"  [Could not parse the plan: {pm_resp[:200]}]")
        return

    brief_text = plan.get("brief", overview[:400])
    milestones = plan.get("milestones", [])
    pm_key = resolve_agent(plan.get("project_pm", "Morgan")) or "Morgan"
    member_keys = []
    members_info = []
    for m in plan.get("members", []):
        k = resolve_agent(m.get("agent", ""))
        if k:
            member_keys.append(k)
            m["agent"] = k  # normalised key
            members_info.append(m)
    # Names not in the roster are dropped (AGENTS[k] would raise KeyError and stop the whole dispatch).

    all_members = list(dict.fromkeys([pm_key] + member_keys))  # de-duplicated, order kept

    _write_project_files(proj_dir, channel_id, brief_text, milestones, pm_key, members_info, all_members)
    print("  📝 Wrote brief.md / tasks.md / members.json")
    print(f"  👥 Team: PM={pm_key}, members={member_keys}")

    # ── kickoff announcement in the channel ──
    pm_dept = AGENTS[pm_key]["department"]
    pm_emoji = DEPT_EMOJI.get(pm_dept, "📋")

    kickoff_msg = (
        f"🚀 **Project {channel_id} is starting!**\n\n"
        f"**Overview**: {brief_text}\n\n"
        f"**Team**:\n"
        f"- PM: {pm_key} ({dept_label(pm_dept)})\n"
    )
    for m in members_info:
        k = m["agent"]
        kickoff_msg += f"- {k} ({dept_label(AGENTS[k]['department'])}) → {m.get('role','')}\n"
    if milestones:
        kickoff_msg += f"\n**Milestones**: {' → '.join(milestones)}\n"
    kickoff_msg += "\nPlease start on your tasks. If you get stuck, ask here right away!"

    write_channel_reply(channel_id, pm_key, pm_dept, pm_emoji, kickoff_msg)
    time.sleep(0.4)

    # ── each member introduces themselves and says what they will do first ──
    for m in members_info:
        k = m["agent"]
        if k == pm_key:
            continue
        time.sleep(0.5)
        dept = AGENTS[k]["department"]
        emoji = DEPT_EMOJI.get(dept, "🤖")
        intro_prompt = (
            f"You have been assigned to project \"{channel_id}\" as **{m.get('role', dept_label(dept))}**.\n\n"
            f"[Overview] {brief_text}\n"
            f"[Your first task] {m.get('first_task','')}\n\n"
            f"Introduce yourself in the channel and say what you will start with.\n"
            f"If you need tools or information, ask @CEO or @{pm_key}.\n"
            f"60-110 words."
        )
        intro = call_agent(client, k, intro_prompt, max_tokens=300)
        if intro:
            write_channel_reply(channel_id, k, dept, emoji, intro.strip())

    # Limit the channel members in channels.json to the actual team (so not everyone is notified).
    ch_json = config.CHANNELS_DIR / "channels.json"
    try:
        chs = json.loads(ch_json.read_text(encoding="utf-8"))
        for ch in chs:
            if ch["id"] == channel_id:
                ch["members"] = all_members
                break
        write_json(ch_json, chs)
    except Exception as e:
        print(f"  [Could not update channels.json: {e}]")

    # Understaffing alert (fewer than 2 people including the PM).
    if len(all_members) < 2:
        alert_msg = (
            f"🚨 **Understaffing alert: {channel_id}**\n\n"
            f"The team for project \"{channel_id}\" has no members besides the PM.\n"
            f"Current team: {', '.join(all_members) if all_members else 'none'}\n\n"
            f"Please assign more members. You can add them from \"👥 Members\" in the UI."
        )
        write_channel_reply("escalations", "Morgan", "PM", "📋", alert_msg)

    print(f"  ✅ Kickoff done: {len(all_members)} people started")


# ── status ────────────────────────────────────────────────────────────────────

def cmd_status(_args):
    s = StateManager().load()
    projects = s.get("projects", [])
    escalations = s.get("escalations", [])

    print("\n" + "="*60)
    print("  AI Virtual Company — dashboard")
    print(f"  {date.today().isoformat()}")
    print("="*60)

    active = [p for p in projects if p.get("status") != "done"]
    done = [p for p in projects if p.get("status") == "done"]

    if not projects:
        print("\n  No projects yet.")
        print("  Start one with 'company.py new'.\n")
    else:
        print(f"\n■ Active projects: {len(active)}\n")
        for proj in active:
            print(f"  [{proj['id']}] {proj['name']}")
            desc = proj.get("description", "")
            if desc:
                print(f"    Summary: {desc[:60]}{'...' if len(desc)>60 else ''}")
            print(f"    Created: {proj.get('created_at','')}")
            tasks = proj.get("tasks", [])
            if tasks:
                print(f"    Tasks ({len(tasks)}):")
                for t in tasks:
                    icon = STATUS_ICON.get(t.get("status", "pending"), "●")
                    pri = PRIORITY_LABEL.get(t.get("priority", "medium"), PRIORITY_LABEL["medium"])
                    owner = t.get("owner", "unassigned")
                    emoji = DEPT_EMOJI.get(AGENTS.get(owner, {}).get("department", ""), "")
                    print(f"    {icon} {pri}  [{emoji}{owner}]  {t['description']}")
            else:
                print("    Tasks: none")
            print()

        if done:
            print(f"■ Finished projects: {len(done)}\n")

    open_esc = [e for e in escalations if e.get("status") == "open"]
    if open_esc:
        print(f"⚠️  Open escalations: {len(open_esc)}")
        for e in open_esc:
            print(f"  - {e['problem'][:50]}  (from: {e.get('from','?')}  {e.get('created_at','')})")
        print()


# ── scan: import pending tasks from projects/*/tasks.md ───────────────────────
# tasks.md lines look like "- [ ] description @Owner #priority". Priorities may be
# written in English or Japanese (高/中/低 = high/medium/low) by hand.
PENDING_RE = re.compile(r'[-*]\s*\[\s*\]\s+(.+)', re.MULTILINE)
DONE_RE = re.compile(r'[-*]\s*\[x\]\s+(.+)', re.MULTILINE | re.IGNORECASE)
OWNER_RE = re.compile(r'@(\S+)')
PRI_RE = re.compile(r'#(high|medium|low|高|中|低)', re.IGNORECASE)
JA_PRIORITY = {"高": "high", "中": "medium", "低": "low"}


def _next_project_id(projects: list) -> str:
    # max(existing id) + 1, so ids never collide after a deletion.
    nums = [int(p["id"][1:]) for p in projects
            if str(p.get("id", "")).startswith("P") and str(p.get("id", ""))[1:].isdigit()]
    return f"P{(max(nums) + 1) if nums else 1:03d}"


def _import_pending(sm, proj: dict, pending_lines: list) -> int:
    existing_descs = {t["description"] for t in proj.get("tasks", [])}
    added = 0
    for line in pending_lines:
        line = line.strip()
        if not line or line in existing_descs:
            continue
        owner_m = OWNER_RE.search(line)
        pri_m = PRI_RE.search(line)
        owner = owner_m.group(1) if owner_m else "Morgan"
        pri_raw = pri_m.group(1).lower() if pri_m else "medium"
        priority = JA_PRIORITY.get(pri_raw, pri_raw)

        # Strip the @owner and #priority tags from the description.
        desc = OWNER_RE.sub("", PRI_RE.sub("", line)).strip(" -")
        # Stored descriptions are tag-free, so compare desc too (no duplicates on a re-scan).
        if desc in existing_descs:
            continue

        # tasks already includes this run's additions, so len() is the next number.
        tid = sm.generate_task_id(proj["id"], len(proj.get("tasks", [])))
        proj.setdefault("tasks", []).append({
            "id": tid,
            "description": desc,
            "owner": owner if owner in AGENTS else "Morgan",
            "status": "pending",
            "priority": priority,
        })
        existing_descs.add(line)
        existing_descs.add(desc)
        added += 1
    return added


def cmd_scan(_args):
    sm = StateManager()
    state = sm.load()

    if not config.PROJECTS_DIR.exists():
        print(f"\nProjects folder not found: {config.PROJECTS_DIR}")
        return

    print("\n" + "="*60)
    print("  🔍 Project scan — reading tasks.md files...")
    print("="*60)

    added_total = 0
    for tasks_md in sorted(config.PROJECTS_DIR.glob("*/tasks.md")):
        proj_name = tasks_md.parent.name
        if proj_name.startswith("_"):
            continue
        content = tasks_md.read_text(encoding="utf-8")

        # Register the project in the state if it is not there yet.
        proj = next(
            (p for p in state["projects"] if p.get("folder") == proj_name or p["name"] == proj_name),
            None
        )
        if proj is None:
            proj = {
                "id": _next_project_id(state["projects"]),
                "name": proj_name,
                "folder": proj_name,
                "description": f"{proj_name} project (imported from tasks.md)",
                "status": "active",
                "created_at": date.today().isoformat(),
                "tasks": [],
            }
            state["projects"].append(proj)
            print(f"\n  ➕ New project registered: {proj_name}")

        pending_lines = PENDING_RE.findall(content)
        added = _import_pending(sm, proj, pending_lines)
        if added:
            print(f"  📋 {proj_name}: imported {added} new task(s)")
            added_total += added
        else:
            done_count = len(DONE_RE.findall(content))
            print(f"  ✅ {proj_name}: pending={len(pending_lines)}, done={done_count} (nothing new)")

    sm.save(state)

    print(f"\n{'─'*60}")
    print(f"  Imported {added_total} task(s) in total.")
    print("  Check them with 'company.py status'.")
    print(f"{'='*60}\n")


# ── run / assign: real work through the Agent SDK ─────────────────────────────

def _import_runner():
    try:
        from agent_runner import run_agent_task
    except ImportError as e:
        print(f"Error: could not import agent_runner: {e}")
        return None
    return run_agent_task


def cmd_run(args):
    run_agent_task = _import_runner()
    if run_agent_task is None:
        return

    kwargs = {"max_turns": getattr(args, "max_turns", 30)}
    cwd = getattr(args, "cwd", None) or None
    if cwd:
        kwargs["cwd"] = cwd

    try:
        run_agent_task(args.agent, args.task, **kwargs)
    except ValueError as e:
        print(f"\n{e}")
    except Exception as e:
        print(f"\nRun error: {e}")


def cmd_assign(args):
    """Have a staff member work on a task from the company state."""
    run_agent_task = _import_runner()
    if run_agent_task is None:
        return

    task_id = args.task_id
    sm = StateManager()
    state = sm.load()

    found_task = None
    for proj in state.get("projects", []):
        for task in proj.get("tasks", []):
            if task["id"] == task_id:
                found_task = task
                break

    if not found_task:
        print(f"Task '{task_id}' not found.")
        print("  Check with: python -X utf8 company.py status")
        return

    found_task["status"] = "in_progress"
    sm.save(state)

    try:
        result = run_agent_task(args.agent, found_task["description"], task_id=task_id)
        found_task["status"] = "done" if not result.is_error else "in_progress"
        sm.save(state)
    except ValueError as e:
        print(f"\n{e}")
        found_task["status"] = "pending"
        sm.save(state)
    except Exception as e:
        print(f"\nRun error: {e}")
        found_task["status"] = "pending"
        sm.save(state)
