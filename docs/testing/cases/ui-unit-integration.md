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
| UT-UI-040 | Unit | DemoBanner | renders nothing when demo mode is off | ui/tests/unit/demo-banner.test.tsx |
| UT-UI-041 | Unit | DemoBanner | shows the DEMO badge and English text by default | ui/tests/unit/demo-banner.test.tsx |
| UT-UI-042 | Unit | DemoBanner | switches to Japanese text with the language | ui/tests/unit/demo-banner.test.tsx |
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
| IT-API-090 | integration | app/api/upload | non-multipart body returns 400 instead of 500 | tests/integration/api-local.test.ts |

**Totals:** 88 unit case IDs (124 executed tests), 58 integration case IDs (118 executed tests).
