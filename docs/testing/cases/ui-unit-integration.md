# UI test cases (Vitest)

Unit = `ui/tests/unit` (UT-UI-###), Integration = `ui/tests/integration` (IT-API-###). Parameterised cases (`it.each`) share one ID; the title of the first variant is shown, with the variant count in brackets.

| ID | level | target | what it checks | file |
|---|---|---|---|---|
| IT-API-001 | Integration | API in demo mode — reads | GET /api/roster lists the 21 fictional staff with English names | ui/tests/integration/api-demo.test.ts |
| IT-API-002 | Integration | API in demo mode — reads | GET /api/channels returns the demo channels with description_en and writes nothing | ui/tests/integration/api-demo.test.ts |
| IT-API-003 | Integration | API in demo mode — reads | GET /api/channels/[id] returns a project channel with its members | ui/tests/integration/api-demo.test.ts |
| IT-API-004 | Integration | API in demo mode — reads | GET /api/channels/[id]/messages returns the seeded conversation with content_en | ui/tests/integration/api-demo.test.ts |
| IT-API-005 | Integration | API in demo mode — reads | GET /api/channels/[id]/pins returns an array | ui/tests/integration/api-demo.test.ts |
| IT-API-006 | Integration | API in demo mode — reads | GET /api/activity returns agent messages newest first with content_en, honouring limit | ui/tests/integration/api-demo.test.ts |
| IT-API-007 | Integration | API in demo mode — reads | GET /api/projects returns maple-bakery with brief_en, text_en tasks and docs content_en | ui/tests/integration/api-demo.test.ts |
| IT-API-008 | Integration | API in demo mode — reads | GET /api/projects/[name]/members and /chat | ui/tests/integration/api-demo.test.ts |
| IT-API-009 | Integration | API in demo mode — reads | GET /api/state returns projects with name_en | ui/tests/integration/api-demo.test.ts |
| IT-API-010 | Integration | API in demo mode — reads | GET /api/escalations returns the sample escalation with content_en and no .en. duplicates | ui/tests/integration/api-demo.test.ts |
| IT-API-011 | Integration | API in demo mode — reads | GET /api/inbox, /api/dm, /api/dm/[employee], /api/workspace return empty collections | ui/tests/integration/api-demo.test.ts |
| IT-API-012 | Integration | API in demo mode — reads | GET /api/board-meeting returns the sample transcript with instruction_en | ui/tests/integration/api-demo.test.ts |
| IT-API-013 | Integration | API in demo mode — reads | GET /api/sse returns 204 (nothing to stream) | ui/tests/integration/api-demo.test.ts |
| IT-API-014 | Integration | API in demo mode — writes are blocked | channels POST → 403 with the demo notice [24 variants] | ui/tests/integration/api-demo.test.ts |
| IT-API-015 | Integration | API in demo mode — writes are blocked | no Python process is spawned and demo-data is left untouched | ui/tests/integration/api-demo.test.ts |
| IT-API-030 | Integration | API (local data) — reads | GET /api/roster parses roster.py, maps titles to English and refreshes on a new mtime | ui/tests/integration/api-local.test.ts |
| IT-API-031 | Integration | API (local data) — reads | GET /api/channels adds channels for new project folders, skipping _ folders and deleted ones | ui/tests/integration/api-local.test.ts |
| IT-API-032 | Integration | API (local data) — reads | GET /api/channels creates general and escalations when channels.json is missing | ui/tests/integration/api-local.test.ts |
| IT-API-033 | Integration | API (local data) — reads | GET /api/channels/[id] adds projectMembers from members.json or from tasks.md + roster | ui/tests/integration/api-local.test.ts |
| IT-API-034 | Integration | API (local data) — reads | GET /api/channels/[id]/messages returns messages, [] for unknown or corrupt files | ui/tests/integration/api-local.test.ts |
| IT-API-035 | Integration | API (local data) — reads | GET /api/activity lists agent messages only, newest first, truncated to 120 chars | ui/tests/integration/api-local.test.ts |
| IT-API-036 | Integration | API (local data) — reads | GET /api/activity treats invalid, zero and negative limits as the default | ui/tests/integration/api-local.test.ts |
| IT-API-037 | Integration | API (local data) — reads | GET /api/projects builds projects with English siblings, deliverables and docs | ui/tests/integration/api-local.test.ts |
| IT-API-038 | Integration | API (local data) — reads | GET /api/projects keeps Japanese tasks when the English list does not line up; [] without projects/ | ui/tests/integration/api-local.test.ts |
| IT-API-039 | Integration | API (local data) — reads | GET /api/escalations merges urgent and normal with content_en from .en.txt | ui/tests/integration/api-local.test.ts |
| IT-API-040 | Integration | API (local data) — reads | GET /api/inbox lists task/urgent/policy files without .en. siblings | ui/tests/integration/api-local.test.ts |
| IT-API-041 | Integration | API (local data) — reads | GET /api/dm summarises the last message per employee, skipping empty and corrupt files | ui/tests/integration/api-local.test.ts |
| IT-API-042 | Integration | API (local data) — reads | GET dm/[employee], state, board-meeting, workspace, pins, chat and members | ui/tests/integration/api-local.test.ts |
| IT-API-043 | Integration | API (local data) — reads | missing state / board meeting files fall back to defaults / 404 | ui/tests/integration/api-local.test.ts |
| IT-API-050 | Integration | API (local data) — channels | POST /api/channels creates a custom channel with a slug id and its folder | ui/tests/integration/api-local.test.ts |
| IT-API-051 | Integration | API (local data) — channels | POST /api/channels validates input (400) and rejects duplicates (409) | ui/tests/integration/api-local.test.ts |
| IT-API-052 | Integration | API (local data) — channels | PATCH /api/channels/[id] renames and re-describes; 404 / 400 on bad input | ui/tests/integration/api-local.test.ts |
| IT-API-053 | Integration | API (local data) — channels | DELETE /api/channels/[id] soft-deletes project channels; general/escalations are protected | ui/tests/integration/api-local.test.ts |
| IT-API-054 | Integration | API (local data) — channels | POST messages to a project channel stores the CEO message, writes an inbox task and dispatches | ui/tests/integration/api-local.test.ts |
| IT-API-055 | Integration | API (local data) — channels | POST an attachment-only message to #general stores it and dispatches to everyone | ui/tests/integration/api-local.test.ts |
| IT-API-056 | Integration | API (local data) — channels | POST messages with attachments to a project channel adds the attachment header | ui/tests/integration/api-local.test.ts |
| IT-API-057 | Integration | API (local data) — channels | POST messages validates input | ui/tests/integration/api-local.test.ts |
| IT-API-058 | Integration | API (local data) — channels | PATCH/DELETE messages edit (editedAt) and delete (also unpins) | ui/tests/integration/api-local.test.ts |
| IT-API-059 | Integration | API (local data) — channels | pins: POST adds to the front once, DELETE removes, missing msgId is 400 | ui/tests/integration/api-local.test.ts |
| IT-API-060 | Integration | API (local data) — channels | react: toggles a user's reaction on and off; unknown message/channel 404, bad input 400 | ui/tests/integration/api-local.test.ts |
| IT-API-061 | Integration | API (local data) — DMs, projects, inbox, workspace | POST /api/dm/[employee] stores the DM, writes an inbox task and dispatches | ui/tests/integration/api-local.test.ts |
| IT-API-062 | Integration | API (local data) — DMs, projects, inbox, workspace | /api/dm/[employee] validation: empty POST, PATCH without content, bad JSON → 400 | ui/tests/integration/api-local.test.ts |
| IT-API-063 | Integration | API (local data) — DMs, projects, inbox, workspace | PATCH/DELETE /api/dm/[employee] edit and delete messages; unknown file/message 404 | ui/tests/integration/api-local.test.ts |
| IT-API-064 | Integration | API (local data) — DMs, projects, inbox, workspace | POST /api/projects creates the project and its channel; duplicates 409; bad input 400 | ui/tests/integration/api-local.test.ts |
| IT-API-065 | Integration | API (local data) — DMs, projects, inbox, workspace | POST /api/projects re-creates a soft-deleted project from scratch | ui/tests/integration/api-local.test.ts |
| IT-API-066 | Integration | API (local data) — DMs, projects, inbox, workspace | POST /api/projects keeps traversal names inside projects/ | ui/tests/integration/api-local.test.ts |
| IT-API-067 | Integration | API (local data) — DMs, projects, inbox, workspace | POST /api/projects/[name]/chat stores the message and writes an inbox task | ui/tests/integration/api-local.test.ts |
| IT-API-068 | Integration | API (local data) — DMs, projects, inbox, workspace | /api/projects/[name]/members POST/DELETE/PUT keep members.json and channels.json in sync | ui/tests/integration/api-local.test.ts |
| IT-API-069 | Integration | API (local data) — DMs, projects, inbox, workspace | POST /api/inbox writes a prefixed file; titles cannot leave inbox/; content is required | ui/tests/integration/api-local.test.ts |
| IT-API-070 | Integration | API (local data) — DMs, projects, inbox, workspace | /api/workspace POST registers an existing folder, DELETE removes it, bad input 400 | ui/tests/integration/api-local.test.ts |
| IT-API-071 | Integration | API (local data) — upload, agents, SSE | POST /api/upload saves an allowed file under public/uploads with a safe name | ui/tests/integration/api-local.test.ts |
| IT-API-072 | Integration | API (local data) — upload, agents, SSE | POST /api/upload rejects no file (400), bad extension or MIME (415) and >20MB (413) | ui/tests/integration/api-local.test.ts |
| IT-API-073 | Integration | API (local data) — upload, agents, SSE | POST /api/dispatch runs company.py dispatch and reports success, failure and spawn errors | ui/tests/integration/api-local.test.ts |
| IT-API-074 | Integration | API (local data) — upload, agents, SSE | POST /api/pdca and /api/proactive start detached background runs | ui/tests/integration/api-local.test.ts |
| IT-API-075 | Integration | API (local data) — upload, agents, SSE | GET /api/sse streams a connected event, pushes update on JSON changes and closes on abort | ui/tests/integration/api-local.test.ts |
| IT-API-080 | Integration | API (local data) — path traversal and bad JSON | channels/[id] [id] GET rejects traversal ids with 400 and touches nothing outside [21 variants] | ui/tests/integration/api-local.test.ts |
| IT-API-081 | Integration | API (local data) — path traversal and bad JSON | channels POST answers malformed / non-object JSON with 400, not 500 [18 variants] | ui/tests/integration/api-local.test.ts |
| UT-UI-001 | Unit | i18n-core constants | exposes en/ja with English as the default and vc_lang as the storage key | ui/tests/unit/i18n-core.test.ts |
| UT-UI-002 | Unit | normalizeLang | keeps supported languages | ui/tests/unit/i18n-core.test.ts |
| UT-UI-003 | Unit | normalizeLang | falls back to English for null [9 variants] | ui/tests/unit/i18n-core.test.ts |
| UT-UI-004 | Unit | translate | returns the Japanese string for ja and the English one for en | ui/tests/unit/i18n-core.test.ts |
| UT-UI-005 | Unit | pickField | uses the _en field in English | ui/tests/unit/i18n-core.test.ts |
| UT-UI-006 | Unit | pickField | uses the original field in Japanese even when _en exists | ui/tests/unit/i18n-core.test.ts |
| UT-UI-007 | Unit | pickField | falls back to the original field when _en is an empty string | ui/tests/unit/i18n-core.test.ts |
| UT-UI-008 | Unit | pickField | falls back when _en is missing or not a string | ui/tests/unit/i18n-core.test.ts |
| UT-UI-009 | Unit | pickField | returns '' for non-string or missing fields and for null/undefined objects | ui/tests/unit/i18n-core.test.ts |
| UT-UI-010 | Unit | departmentLabel | maps PM to PM in English and keeps it in Japanese [11 variants] | ui/tests/unit/i18n-core.test.ts |
| UT-UI-011 | Unit | departmentLabel | covers all 11 departments of roster.py | ui/tests/unit/i18n-core.test.ts |
| UT-UI-012 | Unit | departmentLabel | keeps unknown departments as they are and returns '' for empty input | ui/tests/unit/i18n-core.test.ts |
| UT-UI-013 | Unit | localeOf | maps ja to ja-JP and en to en-US | ui/tests/unit/i18n-core.test.ts |
| UT-UI-020 | Unit | useLang | defaults to English with the en-US locale when nothing is stored | ui/tests/unit/use-lang.test.tsx |
| UT-UI-021 | Unit | useLang | reads a stored ja choice | ui/tests/unit/use-lang.test.tsx |
| UT-UI-022 | Unit | useLang | normalizes an invalid stored value to English | ui/tests/unit/use-lang.test.tsx |
| UT-UI-023 | Unit | useLang | setLang persists to localStorage and dispatches vc-lang-change | ui/tests/unit/use-lang.test.tsx |
| UT-UI-024 | Unit | useLang | updates every other hook instance in the tab | ui/tests/unit/use-lang.test.tsx |
| UT-UI-025 | Unit | useLang | reacts to a storage event for vc_lang from another tab | ui/tests/unit/use-lang.test.tsx |
| UT-UI-026 | Unit | useLang | pick and dept follow the current language | ui/tests/unit/use-lang.test.tsx |
| UT-UI-027 | Unit | useLang | keeps working when localStorage throws (private mode) | ui/tests/unit/use-lang.test.tsx |
| UT-UI-028 | Unit | useLang | returns a stable object while the language does not change | ui/tests/unit/use-lang.test.tsx |
| UT-UI-030 | Unit | HtmlLangSync | sets document.documentElement.lang and follows changes | ui/tests/unit/use-lang.test.tsx |
| UT-UI-031 | Unit | LanguageToggle | renders a labelled radiogroup with EN and 日本語 radios | ui/tests/unit/language-toggle.test.tsx |
| UT-UI-032 | Unit | LanguageToggle | marks EN as checked by default | ui/tests/unit/language-toggle.test.tsx |
| UT-UI-033 | Unit | LanguageToggle | click flips aria-checked and stores the choice | ui/tests/unit/language-toggle.test.tsx |
| UT-UI-034 | Unit | LanguageToggle | is operable from the keyboard (Tab + Enter / Space) | ui/tests/unit/language-toggle.test.tsx |
| UT-UI-035 | Unit | LanguageToggle | two toggles on the page stay in sync | ui/tests/unit/language-toggle.test.tsx |
| UT-UI-036 | Unit | LanguageToggle | uses type=button so it never submits a surrounding form | ui/tests/unit/language-toggle.test.tsx |
| UT-UI-039 | Unit | DemoWriteNotice | renders nothing and leaves fetch alone when demo mode is off | ui/tests/unit/demo-banner.test.tsx |
| UT-UI-040 | Unit | DemoBadge | renders nothing when demo mode is off | ui/tests/unit/demo-banner.test.tsx |
| UT-UI-041 | Unit | DemoBadge | shows a small "Demo" badge; the details ("read-only, fictional data, no AI calls") are its tooltip and screen-reader text | ui/tests/unit/demo-banner.test.tsx |
| UT-UI-042 | Unit | DemoBadge | switches to Japanese with the language | ui/tests/unit/demo-banner.test.tsx |
| UT-UI-043 | Unit | DemoWriteNotice | shows a toast when a non-GET request is refused with { demo: true } and hides it after 6 s | ui/tests/unit/demo-banner.test.tsx |
| UT-UI-044 | Unit | DemoWriteNotice | ignores GETs, other 403s and non-JSON bodies; can be dismissed; restores fetch on unmount | ui/tests/unit/demo-banner.test.tsx |
| UT-UI-045 | Unit | initials | uses the first two letters of a single name | ui/tests/unit/avatar.test.tsx |
| UT-UI-046 | Unit | initials | uses the first letters of two words | ui/tests/unit/avatar.test.tsx |
| UT-UI-047 | Unit | initials | ignores a Japanese title in brackets and splits on _ and - | ui/tests/unit/avatar.test.tsx |
| UT-UI-048 | Unit | initials | falls back to ? for missing names | ui/tests/unit/avatar.test.tsx |
| UT-UI-049 | Unit | Avatar | renders initials hidden from screen readers, with size and highlight classes | ui/tests/unit/avatar.test.tsx |
| UT-UI-050 | Unit | MsgContent | renders plain text inside a pre-wrap wrapper | ui/tests/unit/msg-content.test.tsx |
| UT-UI-051 | Unit | MsgContent | renders **bold** and *italic* | ui/tests/unit/msg-content.test.tsx |
| UT-UI-052 | Unit | MsgContent | renders `inline code` as <code> | ui/tests/unit/msg-content.test.tsx |
| UT-UI-053 | Unit | MsgContent | renders fenced code blocks as <pre> and keeps their content literal | ui/tests/unit/msg-content.test.tsx |
| UT-UI-054 | Unit | MsgContent | highlights mentions of known agents, @all and @CEO as chips | ui/tests/unit/msg-content.test.tsx |
| UT-UI-055 | Unit | MsgContent | renders unknown mentions as plain coloured text, not chips | ui/tests/unit/msg-content.test.tsx |
| UT-UI-056 | Unit | MsgContent | supports Japanese mentions | ui/tests/unit/msg-content.test.tsx |
| UT-UI-057 | Unit | MsgContent | renders headings (#, ##, ###) | ui/tests/unit/msg-content.test.tsx |
| UT-UI-058 | Unit | MsgContent | groups consecutive bullets into one list | ui/tests/unit/msg-content.test.tsx |
| UT-UI-059 | Unit | MsgContent | turns empty lines into <br> | ui/tests/unit/msg-content.test.tsx |
| UT-UI-060 | Unit | MsgContent | keeps URLs as plain text (no autolinking, so no javascript: links) | ui/tests/unit/msg-content.test.tsx |
| UT-UI-061 | Unit | MsgContent | highlights the search query case-insensitively with <mark> | ui/tests/unit/msg-content.test.tsx |
| UT-UI-062 | Unit | MsgContent | does not mark anything when the query is empty or absent | ui/tests/unit/msg-content.test.tsx |
| UT-UI-063 | Unit | MsgContent | does not turn <script> in content into a DOM element | ui/tests/unit/msg-content.test.tsx |
| UT-UI-064 | Unit | MsgContent | does not turn <img onerror> into a DOM element (also inside bold, code and bullets) | ui/tests/unit/msg-content.test.tsx |
| UT-UI-065 | Unit | MsgContent | does not inject HTML through the search query | ui/tests/unit/msg-content.test.tsx |
| UT-UI-070 | Unit | en-sibling | isEnSibling recognises .en.<ext> names only | ui/tests/unit/en-sibling.test.ts |
| UT-UI-071 | Unit | en-sibling | enSiblingPath inserts .en before the extension | ui/tests/unit/en-sibling.test.ts |
| UT-UI-072 | Unit | en-sibling | readEnSibling returns the English file content | ui/tests/unit/en-sibling.test.ts |
| UT-UI-073 | Unit | en-sibling | readEnSibling returns undefined when there is no sibling | ui/tests/unit/en-sibling.test.ts |
| UT-UI-075 | Unit | lib/demo | isDemoMode is true only for DEMO_MODE=true | ui/tests/unit/demo.test.ts |
| UT-UI-076 | Unit | lib/demo | demoGuard returns null outside demo mode | ui/tests/unit/demo.test.ts |
| UT-UI-077 | Unit | lib/demo | demoGuard returns 403 with the bilingual notice in demo mode | ui/tests/unit/demo.test.ts |
| UT-UI-078 | Unit | lib/demo | the notice is bilingual (English and Japanese) | ui/tests/unit/demo.test.ts |
| UT-UI-080 | Unit | lib/api helpers | isSafeSegment accepts general [6 variants] | ui/tests/unit/api-helpers.test.ts |
| UT-UI-081 | Unit | lib/api helpers | isSafeSegment rejects "" [14 variants] | ui/tests/unit/api-helpers.test.ts |
| UT-UI-082 | Unit | lib/api helpers | isStringArray | ui/tests/unit/api-helpers.test.ts |
| UT-UI-083 | Unit | lib/api helpers | readJsonObject parses objects and returns null for bad JSON, arrays and primitives | ui/tests/unit/api-helpers.test.ts |
| UT-UI-084 | Unit | lib/api helpers | badRequest returns 400 with ok:false | ui/tests/unit/api-helpers.test.ts |
| UT-UI-090 | Unit | lib/paths | demo mode reads ui/demo-data and never looks up python | ui/tests/unit/paths.test.ts |
| UT-UI-091 | Unit | lib/paths | COMPANY_ROOT overrides the root; PYTHON_PATH overrides python | ui/tests/unit/paths.test.ts |
| UT-UI-092 | Unit | lib/paths | defaults to the parent of ui/ and uses the first python found on PATH | ui/tests/unit/paths.test.ts |
| UT-UI-093 | Unit | lib/paths | falls back to 'python' when the lookup fails or prints nothing | ui/tests/unit/paths.test.ts |
| UT-UI-095 | Unit | NotificationManager | asks for permission once when it is still 'default' and renders nothing | ui/tests/unit/notification-manager.test.tsx |
| UT-UI-096 | Unit | NotificationManager | notifies once per new channel message and DM, skipping the open page and read items | ui/tests/unit/notification-manager.test.tsx |
| UT-UI-097 | Unit | NotificationManager | does nothing without permission and survives API errors | ui/tests/unit/notification-manager.test.tsx |
| UT-UI-098 | Unit | NotificationManager | uses Japanese titles when the language is ja and skips the open DM | ui/tests/unit/notification-manager.test.tsx |
| UT-UI-100 | Unit | ProactiveTrigger | posts /api/proactive after 3 minutes and every 8 minutes, /api/pdca after 10 minutes | ui/tests/unit/proactive-trigger.test.tsx |
| UT-UI-101 | Unit | ProactiveTrigger | stops all timers on unmount and swallows fetch errors | ui/tests/unit/proactive-trigger.test.tsx |
| UT-UI-103 | Unit | Sidebar | lists the six sections and highlights the current one | ui/tests/unit/sidebar.test.tsx |
| UT-UI-106 | Unit | CompanySidebar (smoke) | loads channels, projects, custom channels and staff from the API | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-107 | Unit | CompanySidebar (smoke) | opens the create-channel dialog and posts the new channel | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-108 | Unit | CompanySidebar (smoke) | shows the language toggle inside the sidebar | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-110 | Unit | cn | joins classes, drops falsy values and lets later Tailwind classes win | ui/tests/unit/utils.test.ts |
| UT-UI-111 | Unit | apiError | replaces the bilingual demo refusal with one language | ui/tests/unit/small-components.test.tsx |
| UT-UI-112 | Unit | apiError | uses the server error string or the fallback | ui/tests/unit/small-components.test.tsx |
| UT-UI-113 | Unit | SkipLinkLabel / NotFoundContent | skip link text follows the language | ui/tests/unit/small-components.test.tsx |
| UT-UI-114 | Unit | SkipLinkLabel / NotFoundContent | 404 content shows the path and links back to #general and the roster | ui/tests/unit/small-components.test.tsx |
| UT-UI-140 | Unit | lib/replay | the stages are CEO → agenda → parallel → final and the replay lasts 60 s | ui/tests/unit/replay.test.ts |
| UT-UI-141 | Unit | lib/replay | toScript splits agenda / CTO·CMO·CFO / final and rejects other shapes | ui/tests/unit/replay.test.ts |
| UT-UI-142 | Unit | lib/replay | typed() reveals a share of the text by code point and clamps the share | ui/tests/unit/replay.test.ts |
| UT-UI-143 | Unit | lib/replay | a card goes waiting → thinking → writing (partial text) → done | ui/tests/unit/replay.test.ts |
| UT-UI-144 | Unit | lib/replay | the three parallel cards overlap: two or more are busy at once, staggered | ui/tests/unit/replay.test.ts |
| UT-UI-145 | Unit | lib/replay | deriveView marks done / active / pending stages and shows everything at the end | ui/tests/unit/replay.test.ts |
| UT-UI-146 | Unit | lib/replay | starts idle, or playing with autoplay; PLAY / PAUSE / TOGGLE switch status | ui/tests/unit/replay.test.ts |
| UT-UI-147 | Unit | lib/replay | TICK advances time only while playing, ignores bad dt and ends in done | ui/tests/unit/replay.test.ts |
| UT-UI-148 | Unit | lib/replay | SKIP jumps to the next stage (starting from idle, keeping pause) and finally to the end | ui/tests/unit/replay.test.ts |
| UT-UI-149 | Unit | lib/replay | RESTART and PLAY after the end replay from 0 | ui/tests/unit/replay.test.ts |
| UT-UI-150 | Unit | lib/replay | reduced motion: starts finished and every event keeps the finished state | ui/tests/unit/replay.test.ts |
| UT-UI-151 | Unit | BoardReplay | renders idle in English: controls, 4-step stepper, empty final box, why-parallel note | ui/tests/unit/board-replay.test.tsx |
| UT-UI-152 | Unit | BoardReplay | autoplay plays: agenda types, the three cards overlap (THINKING / WRITING…), all reach DONE | ui/tests/unit/board-replay.test.tsx |
| UT-UI-153 | Unit | BoardReplay | Pause stops progress, Play resumes, Skip jumps a stage, End and Restart work | ui/tests/unit/board-replay.test.tsx |
| UT-UI-154 | Unit | BoardReplay | Japanese: labels, phase chips, announcements and the meeting text switch language | ui/tests/unit/board-replay.test.tsx |
| UT-UI-155 | Unit | BoardReplay | prefers-reduced-motion: finished state at once, no typing, controls stay, Restart shows the end | ui/tests/unit/board-replay.test.tsx |
| UT-UI-156 | Unit | BoardReplay | renders nothing for a transcript without agenda / parallel / final steps | ui/tests/unit/board-replay.test.tsx |
| UT-UI-157 | Unit | BoardReplay | the timer stops on unmount (no ticks after) | ui/tests/unit/board-replay.test.tsx |
| UT-UI-158 | Unit | FullTranscript | lists the CEO instruction and every step, in the active language | ui/tests/unit/board-replay.test.tsx |
| UT-UI-159 | Unit | AskTheBoard | shows the heading, the sample chip plus one chip per scenario, the hint, and no text input | ui/tests/unit/ask-the-board.test.tsx |
| UT-UI-160 | Unit | AskTheBoard | clicking or pressing Enter on a chip calls onPick with its id; disabled chips do nothing | ui/tests/unit/ask-the-board.test.tsx |
| UT-UI-161 | Unit | AskTheBoard | Japanese labels and hint; renders nothing without scenarios | ui/tests/unit/ask-the-board.test.tsx |
| UT-UI-162 | Unit | demo-data/board/scenarios.json | has the three chips with unique slug ids and a bilingual note | ui/tests/unit/board-scenarios.test.ts |
| UT-UI-163 | Unit | demo-data/board/scenarios.json | every scenario has label / instruction and agenda, CTO, CMO, CFO, final steps in JA + EN | ui/tests/unit/board-scenarios.test.ts |
| UT-UI-164 | Unit | demo-data/board/scenarios.json | the sample meeting (default scenario) also fits the replay | ui/tests/unit/board-scenarios.test.ts |
| UT-UI-165 | Unit | lib/replay | auto-scroll target: parallel stage → executive cards, final stage → final plan; never on restart | ui/tests/unit/replay.test.ts |
| UT-UI-166 | Unit | lib/replay | visibility rule (upper 60 % of the viewport) and page-scroll keys | ui/tests/unit/replay.test.ts |
| UT-UI-167 | Unit | BoardReplay | while playing, scrolls to the cards then the final plan; focus unchanged | ui/tests/unit/board-replay.test.tsx |
| UT-UI-168 | Unit | BoardReplay | no auto-scroll after the user scrolls; resumes after Restart | ui/tests/unit/board-replay.test.tsx |
| UT-UI-169 | Unit | BoardReplay | no auto-scroll with prefers-reduced-motion | ui/tests/unit/board-replay.test.tsx |
| UT-UI-170 | Unit | Channel page | shows the header, day separators, attachments and reactions, and marks the channel read | ui/tests/unit/channel-page.test.tsx |
| UT-UI-171 | Unit | Channel page | search filters messages, shows the count and clears with the button and Escape | ui/tests/unit/channel-page.test.tsx |
| UT-UI-172 | Unit | Channel page | pins and unpins a message only when the server accepts it, and lists pins in the panel | ui/tests/unit/channel-page.test.tsx |
| UT-UI-173 | Unit | Channel page | bookmarks are stored per channel in localStorage | ui/tests/unit/channel-page.test.tsx |
| UT-UI-174 | Unit | Channel page | edits a CEO message (with a server error first) and deletes it after confirmation | ui/tests/unit/channel-page.test.tsx |
| UT-UI-175 | Unit | Channel page | reactions: toggles an existing one and picks a new one from the picker | ui/tests/unit/channel-page.test.tsx |
| UT-UI-176 | Unit | Channel page | composer: @-mention picker with keyboard, attachments and Shift+Enter send | ui/tests/unit/channel-page.test.tsx |
| UT-UI-177 | Unit | Channel page | composer keeps the draft when the upload or the send is refused | ui/tests/unit/channel-page.test.tsx |
| UT-UI-178 | Unit | Channel page | members panel adds and removes members, rolling back when the server refuses | ui/tests/unit/channel-page.test.tsx |
| UT-UI-179 | Unit | Channel page | channel settings validate the name length and save the new name | ui/tests/unit/channel-page.test.tsx |
| UT-UI-180 | Unit | Channel page | empty general channel shows the welcome state; no settings button for #general | ui/tests/unit/channel-page.test.tsx |
| UT-UI-181 | Unit | Channel page | unknown channel shows the 404 view; a failed message load shows a retry notice | ui/tests/unit/channel-page.test.tsx |
| UT-UI-182 | Unit | DM page | shows the partner, the thread with attachments and marks the DM read | ui/tests/unit/dm-page.test.tsx |
| UT-UI-183 | Unit | DM page | search filters the thread and Escape closes it | ui/tests/unit/dm-page.test.tsx |
| UT-UI-184 | Unit | DM page | edits and deletes the CEO's own message | ui/tests/unit/dm-page.test.tsx |
| UT-UI-185 | Unit | DM page | composer uploads attachments and sends with Shift+Enter | ui/tests/unit/dm-page.test.tsx |
| UT-UI-186 | Unit | DM page | composer reports upload and send failures and keeps the draft | ui/tests/unit/dm-page.test.tsx |
| UT-UI-187 | Unit | DM page | empty thread, unknown employee (404 view) and a failed load | ui/tests/unit/dm-page.test.tsx |
| UT-UI-188 | Unit | Projects page | lists projects, opens one and shows tasks, deliverables (with preview) and docs | ui/tests/unit/projects-page.test.tsx |
| UT-UI-189 | Unit | Projects page | an empty project shows the empty states | ui/tests/unit/projects-page.test.tsx |
| UT-UI-190 | Unit | Projects page | project chat: mention picker, Enter to send, draft kept when refused | ui/tests/unit/projects-page.test.tsx |
| UT-UI-191 | Unit | Projects page | workspace path: register, show errors, remove (refused, then accepted) | ui/tests/unit/projects-page.test.tsx |
| UT-UI-192 | Unit | Projects page | loading failure and an empty list | ui/tests/unit/projects-page.test.tsx |
| UT-UI-193 | Unit | Sidebar | unread, decoding and newest-first sorting | ui/tests/unit/sidebar-parts.test.tsx |
| UT-UI-194 | Unit | Sidebar | project channels are newest first; collapsing a section hides it and is remembered | ui/tests/unit/sidebar-parts.test.tsx |
| UT-UI-195 | Unit | Sidebar | deleting a project channel: cancel, failure toast, success redirects away from the open channel | ui/tests/unit/sidebar-parts.test.tsx |
| UT-UI-196 | Unit | Sidebar | create-project dialog validates, shows server errors and opens the new project | ui/tests/unit/sidebar-parts.test.tsx |
| UT-UI-197 | Unit | Sidebar | create-channel dialog: member picking, length check and server error | ui/tests/unit/sidebar-parts.test.tsx |
| UT-UI-198 | Unit | Sidebar | the open channel / DM is marked read; other unread items get a dot | ui/tests/unit/sidebar-parts.test.tsx |
| UT-UI-199 | Unit | Sidebar | mobile drawer opens and closes with the buttons, the backdrop and Escape | ui/tests/unit/sidebar-parts.test.tsx |
| UT-UI-200 | Unit | Sidebar | notification bell asks for permission and hides once granted; blocked state has a hint | ui/tests/unit/sidebar-parts.test.tsx |
| UT-UI-201 | Unit | Sidebar | server-sent updates refetch; on an SSE error it falls back to polling and reconnects | ui/tests/unit/sidebar-parts.test.tsx |
| UT-UI-202 | Unit | lib/chat-format | formats sizes, times and dates and compares days | ui/tests/unit/chat-format.test.ts |
| UT-UI-203 | Unit | lib/chat-format | markRead stores the time per key and ignores broken storage | ui/tests/unit/chat-format.test.ts |
| UT-UI-204 | Unit | lib/motion | every transition, delay included, ends within 300 ms; reduced motion = no duration, no delay | ui/tests/unit/motion.test.tsx |
| UT-UI-205 | Unit | lib/motion | trackArrivals: the first list is the baseline, later ids are fresh, a filtered list is no arrival, a new chat starts over | ui/tests/unit/motion.test.tsx |
| UT-UI-206 | Unit | lib/motion | hand-off chip state: pending → ready when the answer is in → sent once the COO starts | ui/tests/unit/motion.test.tsx |
| UT-UI-207 | Unit | MotionProvider | animation features load after the first render; until then, without a provider and with reduced motion everything is still | ui/tests/unit/motion.test.tsx |
| UT-UI-208 | Unit | MotionProvider | waits for requestIdleCallback when available and cancels it on unmount | ui/tests/unit/motion.test.tsx |
| UT-UI-209 | Unit | Message arrivals | the history a chat opens with does not animate; a message that arrives later fades and slides in and settles; switching chats resets | ui/tests/unit/motion.test.tsx |
| UT-UI-210 | Unit | Message arrivals | reduced motion: an arriving message is shown in its final state at once | ui/tests/unit/motion.test.tsx |
| UT-UI-211 | Unit | DM page | polled replies slide in, the opening history does not | ui/tests/unit/motion.test.tsx |
| UT-UI-212 | Unit | BoardReplay motion | thinking shows pulsing dots and a shimmering skeleton; the answer fades in; hand-off chips go pending → ready → sent; the connector light runs while the COO thinks; merged-from chips on the plan | ui/tests/unit/motion.test.tsx |
| UT-UI-213 | Unit | BoardReplay motion | reduced motion: finished meeting with the hand-off done, nothing mid-transition (every animated opacity is 1) | ui/tests/unit/motion.test.tsx |
| UT-UI-214 | Unit | BoardReplay motion | hand-off chips name each executive's state for screen readers | ui/tests/unit/motion.test.tsx |
| UT-UI-215 | Unit | BoardReplay motion | the merged plan card fades and rises into place within 300 ms of the hand-off | ui/tests/unit/motion.test.tsx |
| UT-UI-216 | Unit | CompanySidebar (smoke) | until the channel list arrives, 3 fixed-height (h-7, aria-hidden) placeholder rows hold the channel and project rows' place; they go once it arrives | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-217 | Unit | CompanySidebar (smoke) | a failed channel request still removes the placeholders | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-218 | Unit | DmPage | the header keeps its department line (blank) while the roster loads, so it does not grow later | ui/tests/unit/dm-page.test.tsx |
| UT-UI-219 | Unit | lib/replay — timeline | toScript: the plan is the agenda speaker's last step, so a later step (a recorded PM WBS) stays out of the replay | ui/tests/unit/replay.test.ts |
| UT-UI-220 | Unit | demo-data/board/recorded.json | each recorded meeting is the real run's text verbatim (compared with eval/local/…/p1-r0-board.json), with the run's own numbers, token cap, bilingual cap note and the replay shape [2 variants] | ui/tests/unit/board-scenarios.test.ts |
| UT-UI-221 | Unit | AskTheBoard | a recorded scenario's chip is marked "Real run" and the hint says what the recordings are (EN + JA) | ui/tests/unit/ask-the-board.test.tsx |
| UT-UI-222 | Unit | RecordedNote | states the real duration (replay sped up), calls, tokens, the token cap and links the raw output | ui/tests/unit/recorded-note.test.tsx |
| UT-UI-223 | Unit | RecordedNote | Japanese; without hardware, cap or source those parts are left out | ui/tests/unit/recorded-note.test.tsx |
| UT-UI-224 | Unit | lib/route-suggest | every shared example in tests/fixtures/routing_cases.json gets the route, functions and signals the Python rules give it | ui/tests/unit/route-suggest.test.ts |
| UT-UI-225 | Unit | lib/route-suggest | the three eval prompts route board / single / board; reasons keep the found keywords | ui/tests/unit/route-suggest.test.ts |
| UT-UI-226 | Unit | lib/route-suggest | edge cases: empty / null, whole words only, amounts, long text counted in code points (as Python does) | ui/tests/unit/route-suggest.test.ts |
| UT-UI-227 | Unit | RouteHint | suggests the board meeting with its reasons, labelled rule-based and non-blocking | ui/tests/unit/route-hint.test.tsx |
| UT-UI-228 | Unit | RouteHint | single answer; three functions read 'a, b and c'; Japanese labels; empty and long instructions | ui/tests/unit/route-hint.test.tsx |
| UT-UI-229 | Unit | demo-data/board/recorded.json | the main recording is the 1,500-token run (21 min 32 s, 13,094 tokens); the 700-token one says some answers are cut off | ui/tests/unit/board-scenarios.test.ts |
| UT-UI-230 | Unit | RecordedNote | a recording's own cap note (EN / JA) replaces the generic 'capped' sentence | ui/tests/unit/recorded-note.test.tsx |
| UT-UI-231 | Unit | StaffRun | the recorded Finance staff run: "Real run" label, "qwen2.5:7b-instruct (Ollama, local, not Claude)", real timing and tokens, the model reply verbatim, the code's table (over / within / exactly at budget, -¥ differences), reconciliation line, Markdown report, link to the raw JSON | ui/tests/unit/staff-run.test.tsx |
| UT-UI-232 | Unit | StaffRun | Japanese labels around the verbatim reply; several attempts are numbered; without hardware or source those parts are left out | ui/tests/unit/staff-run.test.tsx |
| UT-UI-233 | Unit | StaffRun | renders nothing when the recording is missing (404) or malformed; yen() formats like the code's report | ui/tests/unit/staff-run.test.tsx |
| UT-UI-234 | Unit | StaffRun · ReviewFlags | "Needs review (flagged by code)" lists near-budget categories (±5%, the rule stated), uncategorized items and low-confidence labels in English | ui/tests/unit/staff-run.test.tsx |
| UT-UI-235 | Unit | StaffRun · ReviewFlags | Japanese "要確認" box with nothing flagged and the note that an older recording has no confidence marks; without review data no box is shown | ui/tests/unit/staff-run.test.tsx |
| UT-UI-236 | Unit | BoardMeetingView | The sample meeting passed from the server renders at once (heading, note, Ask the board, route hint, idle replay, full transcript) without fetching /api/board-meeting | ui/tests/unit/board-meeting-view.test.tsx |
| UT-UI-237 | Unit | BoardMeetingView | Picking a scenario fetches and shows it; a failed fetch shows an alert; the sample chip returns to the server-provided meeting without a fetch | ui/tests/unit/board-meeting-view.test.tsx |
| UT-UI-238 | Unit | BoardMeetingView | No sample from the server shows the reload message; `?autoplay=1` (initialAutoplay) starts the replay playing | ui/tests/unit/board-meeting-view.test.tsx |
| UT-UI-239 | Unit | CompanySidebar | The Team list starts folded; when folded, the heading shows a pill with how many agents need you (EN / JA) | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-240 | Unit | CompanySidebar | With no open escalations (/api/escalations empty) the #escalations and Workspace › Escalations links are neutral: no red, no count badge | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-241 | Unit | CompanySidebar | With open escalations both links are red with a tabular-nums count badge and the name "N open escalations"; other links stay neutral | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-242 | Unit | StaffRun | Expense table: one row per expense (#, item, amount, the model's category, the category's budget verdict, needs-review flag incl. uncategorized / low confidence / ±5%); amounts tabular-nums; scrolls in a focusable region; the verbatim reply JSON is in a disclosure (aria-expanded / aria-controls), collapsed at first | ui/tests/unit/staff-run.test.tsx |
| UT-UI-243 | Unit | StaffRun | Expense table and disclosure in Japanese; no review column without review data; no table without per-expense data | ui/tests/unit/staff-run.test.tsx |
| IT-API-090 | integration | app/api/upload | non-multipart body returns 400 instead of 500 | tests/integration/api-local.test.ts |
| IT-API-110 | Integration | API in demo mode — board meeting | GET /api/board-meeting lists the Ask-the-board scenarios and flags demo mode | ui/tests/integration/api-demo.test.ts |
| IT-API-111 | Integration | API in demo mode — board meeting | GET /api/board-meeting?scenario=hire-designer returns that transcript (200, JA + EN) [3 variants] | ui/tests/integration/api-demo.test.ts |
| IT-API-112 | Integration | API in demo mode — board meeting | an unknown scenario is 404; malformed / traversal-like ids are 400 and leak nothing | ui/tests/integration/api-demo.test.ts |
| IT-API-113 | Integration | API (local data) — board meeting scenarios | without a scenarios file the sample meeting is unchanged (scenarios: [], demo: false) and ?scenario is 404 | ui/tests/integration/api-local.test.ts |
| IT-API-114 | Integration | API (local data) — board meeting scenarios | a local scenarios file is served; invalid ids in it are hidden; a corrupt file counts as none | ui/tests/integration/api-local.test.ts |
| IT-API-115 | Integration | API in demo mode — board meeting | ?scenario=recorded-saas-costs returns the main real run (1,500-token cap, 1291.82 s): its own note (not "fictional"), run facts, six steps with the original text | ui/tests/integration/api-demo.test.ts |
| IT-API-116 | Integration | API (local data) — board meeting scenarios | recorded meetings (board/recorded.json) follow the pre-written ones, flagged `recorded: true`, with their own note; alone they still work | ui/tests/integration/api-local.test.ts |
| IT-API-117 | Integration | API in demo mode — board meeting | ?scenario=recorded-saas-costs-cap700 returns the first run (700-token cap) with its cut-off note and six verbatim steps | ui/tests/integration/api-demo.test.ts |
| IT-API-118 | Integration | API in demo mode — board meeting | ?staff=finance-expense-check returns the real Finance run (qwen2.5:7b-instruct, 98.8 s, 1 call, 2,791 + 155 tokens) with the replies and report equal to the recording in eval/local-staff/; an unknown id is 404 | ui/tests/integration/api-demo.test.ts |
| IT-API-119 | Integration | API (local data) — board meeting scenarios | ?staff=<id> serves a local board/staff-runs.json with its note; missing, corrupt or shapeless files and unknown ids are 404, malformed ids 400 | ui/tests/integration/api-local.test.ts |
| IT-API-120 | Integration | API in demo mode — board meeting | the Finance staff run carries the code's "needs review" flags: the near-budget list matches the ±5% rule applied to the served figures, nothing uncategorized, no confidence asked in that recording | ui/tests/integration/api-demo.test.ts |
| UT-UI-120 | Unit | StartContent (/start) | English page: one h1 with the agent count, demo note, buttons and cards with their targets | ui/tests/unit/start-page.test.tsx |
| UT-UI-121 | Unit | StartContent (/start) | Japanese page when the language is ja, without the English copy | ui/tests/unit/start-page.test.tsx |
| UT-UI-122 | Unit | StartContent (/start) | stats show the roster counts passed in and the numbers from PROJECT_STATS; no demo note outside demo mode | ui/tests/unit/start-page.test.tsx |
| UT-UI-123 | Unit | teamStats / PROJECT_STATS | counts agents and distinct departments; the constants match docs/testing/TEST_REPORT.md | ui/tests/unit/start-page.test.tsx |
| UT-UI-125 | Unit | StatusDot | working / needs_you / idle / unknown / missing → role=img with the right label and colour [5 variants] | ui/tests/unit/agent-status.test.tsx |
| UT-UI-126 | Unit | StatusLegend | lists the three states; dot and legend follow the language | ui/tests/unit/agent-status.test.tsx |
| UT-UI-127 | Unit | lib/agent-status | normalizeStatus / statusOf / agentKeyOf map every input to a known state | ui/tests/unit/agent-status.test.tsx |
| UT-UI-128 | Unit | CompanySidebar (smoke) | 'Start here' is the first navigation link; the product is named AI Virtual Company | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-129 | Unit | CompanySidebar (smoke) | the team heading counts the agents; each agent has a status light from /api/agent-status | ui/tests/unit/company-sidebar.test.tsx |
| UT-UI-130 | Unit | CompanySidebar (smoke) | an agent missing from the status map shows Idle | ui/tests/unit/company-sidebar.test.tsx |
| IT-API-100 | Integration | API in demo mode — agent status | GET /api/agent-status: all 21 roster agents, Alex and Kai working, Morgan needs you, the rest idle | ui/tests/integration/api-agent-status.test.ts |
| IT-API-101 | Integration | API in demo mode — agent status | unknown values → idle; missing or malformed agent_status.json → everyone idle | ui/tests/integration/api-agent-status.test.ts |
| IT-API-102 | Integration | API (local data) — agent status | working from in_progress tasks, needs_you from escalation filer lines (wins); .en siblings ignored | ui/tests/integration/api-agent-status.test.ts |
| IT-API-103 | Integration | API (local data) — agent status | no state / escalation folders → everyone idle; no roster → {} | ui/tests/integration/api-agent-status.test.ts |

**Totals:** 194 unit case IDs (235 executed tests), 73 integration case IDs (135 executed tests).
