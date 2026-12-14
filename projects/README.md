# Projects — Project Management

## Folder layout

```
projects/
├── _inbox/          ← drop zone for new projects (not yet organized)
├── _template/       ← template to copy when starting a new project
├── _done/           ← archive of finished projects
└── {project-name}/  ← active project (one folder per project)
    ├── brief.md     ← project summary and requirements
    ├── wbs.md       ← WBS and schedule (managed by Morgan)
    ├── tasks.md     ← tasks per owner (who is holding what)
    └── test_spec.md ← test specification (managed by Blake)
```

## New project flow

1. Put a project memo in `_inbox/`
2. Ask Morgan (PM) to create the WBS
3. Copy `_template/` to create the `{project-name}/` folder
4. Fill in the requirements in `brief.md`
5. Fill in `wbs.md` and `tasks.md` and start work
6. When done, move the folder to `_done/`

## Task status markers
- 🔲 Not started
- 🔄 In progress
- ✅ Done
- ⏸ Blocked (waiting on someone)
