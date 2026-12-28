# dsh-prompt-scope

[简体中文](README.md) · **English**

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-prompt-scope"><img src="https://img.shields.io/npm/v/dsh-prompt-scope.svg?style=flat-square&logo=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/dsh-prompt-scope"><img src="https://img.shields.io/npm/dw/dsh-prompt-scope.svg?style=flat-square&logo=npm" alt="npm downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square" alt="license: MIT"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%5E22.19.0%20%7C%7C%20%3E%3D24.0.0-339933.svg?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node"></a>
  <a href="README.en.md#installation"><img src="https://img.shields.io/badge/DSH-%3E%3D0.2.3--alpha.3%20%3C0.5.0--0-6f42c1.svg?style=flat-square" alt="DSH"></a>
</p>

> **dsh-prompt-scope** is a DeepSeek Harness (DSH) plugin that manages, **per session**, the system prompt, skills and MCP servers a model receives — so every conversation can have its own reusable capability setup, locked once the conversation starts.

**Terminology**: the UI term **capability plan** = skill selection + MCP selection + plugin tool groups. Code, HTTP ops and data files use `plan` (`plan.*`, `plans/<id>.json`, `planId`). A **persona profile** is a reusable system-prompt customization with three slots: persona prefix, an optional standalone section, and persona suffix; it is **bound directly on a scope layer** (global / workspace / session), independent of capability plans, and inherits session > workspace > global. **Agent preset** refers exclusively to DSH's built-in composition feature (see below).

- 🎯 **Independent per conversation** — each conversation has its own prompt, skill list and MCP list, without cross-talk.
- 🧭 **Three scope layers** — both persona profiles and capability plans bind to global / workspace / session with priority **session > workspace > global**.
- 🔒 **Locked once started** — adjust freely before the first message; afterwards the configuration managed by this plugin is frozen and does not drift. DSH still assembles the system prompt on every request, and runtime system updates from the host or other plugins are outside this freeze.
- 💾 **Self-owned data** — stored under `$DSH_HOME/prompt-scope/`; the plugin does not write `~/.agents` or modify profile patches.

## Features

- **Session-scoped skill toggle** — **Exactly the same visibility as DSH**: skills from the global layer, Agent preset layer (including preset `customSkillDirs` such as `dsh-doc`) and bundled skills are all listed and can be toggled per session. The skill catalog, the `skill` tool and the `/` menu are filtered together; saving refreshes the `/` menu immediately. Skills are grouped by source with group-level select/clear; like MCP it uses an explicit mode: `All enabled` (new skills default to enabled) or `Only selected` (allow-list, empty list = all disabled).
- **Session-scoped MCP toggle** — Servers/tools already registered by DSH: server-level on/off plus tool-level selection. Hidden from the model schema, instructions sections and on-demand catalog sections removed, calls rejected as a fallback, without affecting other sessions. Real MCP servers and plugin tool groups each use an independent explicit mode: `All enabled` (newly connected servers are available by default; only the disabled list is stored) or `Only selected` (allow-list, empty = all disabled).
- **Project `.mcp.json` discovery** — Off by default. After enabling it on the MCP page, the session panel discovers the nearest project `.mcp.json` from the current working directory. The workspace layer has two states: **start** (record configuration only, run nothing) and **connect** (default connection for inherited sessions). Inherited sessions can only change their own connection; they cannot connect while the workspace has not started the server. Sessions that explicitly pick a plan do not inherit the workspace state and use a single "start & connect" toggle. Toggles in the session panel are drafts until **Save to this session**: nothing is written and no project command runs before saving. The project command only runs on connect; tools appear as `mcp__<name>__*`. Saved state becomes stale when the file changes. OAuth and `${...}` expansion are unsupported; discovery itself never runs commands.
- **Read-only MCP catalog** — The MCP page lists the servers and tools already connected to the host for inspection; the plugin does not add servers, mount connections or manage OAuth.
- **Instruction sources** — Lists the instruction locations DSH reads by default (`$DSH_HOME`, `~/.agents`, repository root up to cwd with `.local` overrides, session-nested directories) and lets you add extra instruction roots (top-level `AGENTS.md` / `CLAUDE.md`, not recursive). Separate page from skill sources.
- **Skill sources** — Add custom skill roots and exclude sources; the default set matches DSH (no extra Codex directories). Sources are listed by rank, each card can expand to the skills actually discovered there with real paths, and sources that currently have skills are highlighted. Saving invalidates the catalog.
- **Skills market** — Ships with three built-in markets: **skills.sh, SkillsMP and Tessl Registry**; you can also add other skills.sh-compatible markets, GitHub skill libraries or local skill libraries. Browse/search, preview `SKILL.md` and install skills into the plugin-owned directory (`storageDir/skills/`, default `$DSH_HOME/prompt-scope/skills/`). Installed skills appear under the `skill-market` source in Skill sources and session skill toggles; overwrite confirmation, uninstall and install records are included. Only files are downloaded; scripts inside skills are never executed.
- **Session-level AGENTS.md disable** — Lists every instruction file the host reads (user-global + project chain) and lets you disable any of them per session.
- **Plugin tools** — Lists plugin-owned tools by providing plugin (one card per plugin, groups inside), with whole-plugin or whole-group **global exclusion**; the session panel and plans toggle the same groups, and global exclusion wins.
- **Persona profiles** — Full CRUD, duplicate, soft delete to trash, JSON import/export, template variables such as `{{cwd}}`, and **three independent slots that can be active at the same time** (see "System-prompt slots"); profiles are bound directly on the global / workspace / session layers, and a new session can inherit or choose its own profile independently of the capability plan.
- **Capability plans** — Skill selection + MCP selection + plugin tool groups bundled into one plan, bindable to the three scope layers. The editor groups skills by source and only lists stable sources (global / user / bundled / preset); project-level sources are previewed from a workspace layer's cwd.
- **Structured workspace/global layers** — Workspace and global layers bind a capability plan and a persona profile directly, and are edited as three blocks — instructions / skills / MCP — each in "inherit from parent" or "override in this layer" state. No raw JSON overrides or per-layer append text. Workspace layers provide a project-level projection (project-chain instructions, project skills, project `.mcp.json`; prompt and instruction previews are separate, and the prompt preview is marked "plugin-contributed sections only"). Inherited content is shown read-only with its source. Project `.mcp.json` servers can be marked "start" and "connect" per workspace layer; unchecking start disconnects already-mounted servers in unfrozen inherited sessions. Sessions that pick a plan explicitly are not affected by the layer and use the merged toggle in the session panel.
- **Instant plan-switch preview** — Switching the plan in the session drawer immediately re-renders skills/MCP/AGENTS.md/append text for the target plan; unsaved field edits participate in the preview and switching back restores them. The persona profile selection is kept and the saved result matches the preview.
- **Pre-save prompt preview** — "Preview prompt" assembles the current draft (including unsaved edits) through the **real assembly path** and shows sections (name / order value / source / characters / token estimate / read-only flag) plus the rendered text. System sections only. Draft project-MCP toggles are included: an unsaved "start & connect" server is temporarily connected for the preview (then disconnected, nothing written); a previously mounted server removed in the draft is excluded with a note that saving will disconnect it. The preview reflects the assembly at that moment only: sections that the host or other plugins generate from runtime state (for example, a `plugin:*` rules section injected after its tool is first called) are not frozen by this plugin's configuration; zero-length sections are marked "empty now" and the session preview explains this difference. Freezing does not snapshot the system prompt; DSH records later changes as appended system updates. The preview writes nothing; save only when satisfied.
- **Separate instruction preview** — "Preview instructions" **computes the durable user messages** a session would receive from the current configuration without sending a turn (unsaved toggles included): one host message (user-level + project chain) and one plugin message (appended roots), each with the raw `<system-reminder>` content, file list, characters and tokens. Kept separate from prompt preview because DSH treats the system prompt and instruction files as distinct objects.
- **Unsaved-change guard** — When the draft differs from the saved configuration, "Modified, not saved" stays in the footer (it disappears when reverted). Closing via overlay, × or Esc asks for confirmation first; cancel keeps the drawer open.
- **MCP server/tool linkage** — Selecting a server selects all of its tools; clearing it clears them all. Individual tools can still be adjusted.
- **Pre-conversation selection** — Choose a capability plan and a persona profile before a new session starts; the host consumes the pending record once when an Agent is created for that cwd.
- **Sub-agent and ordinary-fork inheritance** — Spawn / fork / team sub-sessions and top-level ordinary session forks copy the parent session layer and snapshot when created, so prompt, skill toggles and MCP selection match the parent. Sub-sessions can diverge before they are frozen.
- **Audit and rollback** — Atomic writes, the latest N backups per file, trash restore, restore-default, and explicit data purge.
- **Cleanup of deleted sessions** — When a session is deleted externally (manual archive deletion or a third-party session manager), its orphaned layer is listed under Scopes → Sessions in a picker dialog; the sidebar "to clean" metric shows the count and rows can be cleaned individually or in bulk (into trash, restorable).

## Screenshots

> Screenshots come from an isolated instance with demo data; no real conversations are included. The UI screenshots use the Chinese locale.

<p align="center">
  <img src="docs/images/admin-plans.png" width="49%" alt="Admin: capability plans">
  <img src="docs/images/scope-layer.png" width="49%" alt="Scopes: workspace layer configuration">
</p>
<p align="center">
  <img src="docs/images/session-panel.png" width="49%" alt="Session panel">
  <img src="docs/images/prompt-preview.png" width="49%" alt="Pre-save prompt preview">
</p>

## Relationship to official Agent presets

Since DSH 0.2.2, the official **Agent preset** is a set of Cordis plugin rows (tools, persona, skill providers, MCP clients, etc.) registered in **preset scope**: bound when a session is created, switchable while the session is blank, locked once the conversation starts. It decides **whether** a session has a capability and can add or remove whole groups.

The plugin's **capability plan** is an **agent-scope** session configuration, positioned as **"default subtraction + skill addition"**:

- **Default subtraction**: for skills and MCP that DSH already sees, only shrink visibility per session and add prompt content; DSH's own discovery result is unchanged.
- **Skill addition**: `.agents/skills` layers from cwd upwards and user-defined skill roots are discovered by the plugin and can be toggled per session.
- **MCP is subtraction only**: already-registered MCP servers are filtered per session; project `.mcp.json` is explicitly mounted per session by the plugin, but OAuth/credentials are not taken over and the host configuration is not rewritten.

The two are independent and can be used together:

| Dimension | Official Agent preset | Plugin capability plan |
|---|---|---|
| Nature | Plugin composition | Prompt + skills + MCP selection |
| Activation | Bound to a new session; locked after the first message | Applies from the next turn, but only before the session is frozen; read-only after the first message |
| Scope | Can add/remove capabilities | Prompt/skills can add; host MCP can only be filtered; project `.mcp.json` can be explicitly mounted per session |
| Data | `@deepseek-ai/dsh-agent-preset` row | `$DSH_HOME/prompt-scope/` JSON |

Boundaries: prompt slot states can cover the official preset's persona sections; already-registered MCP can only be filtered, never added or have OAuth managed; project `.mcp.json` is the explicit session-level mount exception.

## Installation

```sh
dsh plugin --profile web add dsh-prompt-scope
dsh --profile web --dump-config   # confirm only the prompt-scope entry was added
# restart dsh web afterwards (new client packages require a restart)
```

> Installing from a local checkout (development / before publishing):
> `dsh plugin --profile web add <path-to-repo>`.

Requires DSH `>=0.2.3-alpha.3 <0.5.0-0` (the 0.2.3, 0.3.x and 0.4.x host lines) and Node `^22.19.0 || >=24.0.0`.

This section is derived from the package manifest (`package.json`): the command and package name come
from `name`, the version requirements from `engines.dsh` / `engines.node`. After a version bump run
`pnpm run install-info` to check it — `test/manifest.test.mjs` fails when this section drifts from the
manifest.

## Usage

- **Sidebar entry**: click "Prompt & capability scope" in the left sidebar (after the MCP connector) to open the full management UI. The left navigation is grouped into **Content / Distribution / Maintenance** (Persona profiles / Capability plans / Scopes / Instruction sources / Skill sources / Skills market / MCP / Plugin tools / Trash); the right side shows the current page. The sidebar footer keeps the metrics (configuration layers / taken over / to clean) and the data directory path (copyable). Each page has consistent primary actions, empty states and list layouts (create/edit/duplicate/delete/import/export/preview; Skills market manages multiple market/library sources and installs or uninstalls skills). The plugin card page only keeps a summary and a pointer to the sidebar.
- **Scopes page**: switch between Sessions / Workspaces / Global tabs. Session layers show the session title, takeover status, cwd, plan, persona profile and last configuration update; clicking the title opens that session. A layer that failed to persist is shown as a dashed row with an "unsaved configuration" badge. Workspace and global layers edit inline: opening the structured panel shows the capability plan and persona profile bindings at the top, and the three blocks (instructions / skills / MCP × inherit/override) with layer preview and an "unfrozen sessions will be affected" notice. **Orphaned session layers** of deleted sessions are listed via the "Deleted sessions (N)" picker and can be cleaned individually or in bulk (into trash). Lists support pagination (10/20/50 per page, jump to page).
- **Composer button**: opens the right-hand session drawer. It starts with the persona profile (choose independently — inherit from parent or pick one; it does not follow plan switches and is not locked by the inherited-plan read-only state), then the capability plan, then select skills (grouped by source, group-level select/clear), switch the MCP mode (all / only selected) and select servers and tools (selecting a server selects all its tools), toggle plugin tools per plugin (one card per plugin, groups switchable; plugin tool groups have their own mode and do not affect real servers; groups unavailable to this session are marked "not provided in this session" and read-only), "Preview prompt" (previews the draft before saving) and Restore defaults. Switching plans previews the configuration immediately; unsaved changes keep a reminder in the footer and closing asks for confirmation. After saving the UI notes "Saved: this session has not started yet, so the configuration will be fixed when the first message is sent". "Restore defaults" forgets settings stored for this session only (including unsaved edits) and returns to the workspace/global settings or the initial state (all skills and MCP enabled, no appended prompt).
- **Before the conversation starts**: the drawer's "pre-conversation selection" writes a pending capability plan and persona profile; the next new session created in that workspace consumes it.

## Skill sources

**The default set matches DSH exactly**: every skill DSH can read is listed and can be toggled per session.

| Source | Provided by | Plugin behavior |
|---|---|---|
| Project `<project-root>/.dsh/skills`, `.agents/skills` | DSH `skill-filesystem` | Read through the parent scope; listed and toggleable |
| User `~/.agents/skills` | DSH | Same (not scanned again) |
| User `$DSH_HOME/skills` | DSH | Same (not scanned again) |
| Preset `customSkillDirs` (incl. `dsh-doc`) | DSH Agent preset | Same (not scanned again) |
| Bundled `bundled` (e.g. `office`) | DSH bundled skill packages (plugin assets + optional `$DSH_BUNDLED_SKILL_DIR`) | Same |
| `.agents/skills` from cwd upwards | **Plugin addition** | DSH only scans the nearest project root; the plugin adds upper layers |
| User-defined roots (multiple) | **Plugin addition** | Explicitly added; additive only |
| Plugin Skills market install directory (`<data dir>/skills`) | **Plugin addition** | Installed on the Skills market page; source `skill-market` (rank 450), excludable or uninstallable |

DSH **does not read** `${CODEX_HOME}/skills` or `/etc/codex/skills`; the plugin does not either.

- **Catalog resolution root**: with no live session, `catalog.skills` uses the neutral root `$DSH_HOME` and does not treat the `dsh web` start directory as a project root. To inspect project-level sources for a workspace, open that workspace layer's structured panel under Scopes and preview by cwd (the plan editor has no resolution-directory input).
- **Sources page**: lists all known sources by rank (symbolic location, real directory or resolution reason, owner, current skill count); sources with skills are highlighted. Each card can expand to show all skills and their real paths. `bundled` is composed of `$DSH_BUNDLED_SKILL_DIR` and per-package assets, so it has no single directory; verify by skill path.

- Skill layout: `<name>/SKILL.md` (YAML frontmatter with `name` + `description`, body is the instruction) or flat `<name>.md`; optional `disable-model-invocation` / `user-invocable` control model and `/` menu visibility.
- Reading uses `scopeParentOf(agent)`: it covers the global and preset layers while avoiding the plugin's own mask provider (which would recurse).
- Duplicate skill names are resolved by the registry's layering (nearer layer wins; same-layer lower rank wins); the plugin does not override host labels.
- Plugin-discovered sources are tagged `openai-project` / `openai-custom` / `skill-market`, alongside the host's `project-*` / `user-*` / `bundled`.

## Skills market

The **Skills market** page in the management UI supports adding **multiple** sources. The source list is
stored in the `skillMarkets` field of `settings.json`; each record gets a stable id from
`kind + location + ref + path`, and adding the same source twice is deduplicated.

| Type | Location form | Discovery | Installation |
|---|---|---|---|
| Skills market (`skills-sh`) | Built in: `https://skills.sh`, `https://skillsmp.com`, `https://tessl.io`; other skills.sh-compatible API URLs also work | skills.sh: leaderboard `/api/skills/all-time/<page>` and search `/api/search?q=...`; SkillsMP: `/api/v1/skills/search` (keyword required); Tessl: `api.tessl.io/experimental/search` (empty query lists all) | skills.sh downloads from `/api/download/<owner>/<repo>/<skillId>`; SkillsMP / Tessl entries point to a GitHub skill directory and are read through the Contents API |
| GitHub skill library (`github`) | `owner/repo` or `https://github.com/owner/repo`, optionally `/tree/<ref>/<path>` to pin a branch and subdirectory | recursive GitHub repository tree for `SKILL.md`, then read frontmatter | download every file under the skill directory |
| Local skill library (`local`) | absolute local directory | recursively discovers `<any subdir>/SKILL.md` and top-level flat `<name>.md` | copy the skill directory (flat files become directories) |

- **Install target**: files are written to `<data dir>/skills/<skill name>/` (name from the `SKILL.md`
  frontmatter), with source, item id and update time recorded in `<data dir>/skill-installs.json`.
  Installation writes to a temporary directory and atomically replaces the target, rolling back the
  previous copy on failure.
- **Editing sources**: each source card has an Edit action for the display name, type and location.
  Renaming keeps the source id and refreshes the source name shown for installed skills; changing the
  type or location produces a new source identity and id.
- **Built-in markets**: `skills.sh`, `SkillsMP` and `Tessl Registry` always appear in the source list with a
  Default badge and cannot be edited or removed. Other saved sources are preserved and missing built-in
  markets are appended. SkillsMP requires a keyword; Tessl lists all skills for an empty query. Detail,
  preview and installation for both read the item's GitHub skill directory through the Contents API
  instead of downloading the whole repository tree.
- **Discovery and toggles**: the install directory is scanned by `openai-skills` as the `skill-market`
  source (rank 450), so installed skills appear on the Skill sources page and in session skill toggles.
  The source can be excluded on the Skill sources page; after install or uninstall the host clears
  the scan cache and refreshes live sessions, so the `/` menu updates without a page refresh.
- **Pagination**: the skill list shares the same pager as the Scopes page — page numbers with
  ellipses, previous/next, 10/20/50 rows per page and a jump input. The skills.sh leaderboard
  fetches the needed remote 200-row pages to fill the requested page; search fetches up to 200
  results once and paginates locally.
- **Conflicts and uninstall**: installing an existing skill name returns `conflict` and the UI asks
  for confirmation before retrying with `overwrite: true`. Reinstalling replaces the copy installed
  from the same source. Uninstalling removes only the copy under the plugin install directory; the
  original files in a local library and the remote source are untouched.
- **Security**: market/library content is third-party instruction text. Installation only writes
  files and never runs scripts; paths reject absolute paths, `..` and symlinks; skills have file-count,
  per-file and total-size limits; responses have size and timeout limits. GitHub uses the public
  unauthenticated API (rate-limited); when the repository tree is truncated, set the source `path`
  to narrow the scan. Entries from non-GitHub origins on skills.sh can be browsed but not downloaded.
- **Third-party API boundaries**: SkillsMP uses its public search API (anonymous daily/per-minute limits);
  Tessl Registry uses its public `experimental` search endpoint, which may change. Both read skill files
  from public GitHub repositories; private repositories are not supported yet.
- **Network boundary**: requests go only to the sources the user explicitly added and browses or
  installs from; no plugin data is sent elsewhere and there is no telemetry.

## Instruction sources

DSH's `agent-instructions` discovers instruction files in the following order; the "Instruction sources" page lists exactly these locations (symbolic location, current real path, existence, file names read). Lower read numbers are broader and read first; higher numbers are more specific and take precedence on conflicts:

| Read order | Source | Location | Files |
|---|---|---|---|
| 1 | `user-dsh` | `$DSH_HOME/AGENTS.md` | `AGENTS.md` |
| 2 | `user-agents` | `~/.agents/AGENTS.md` (`$DSH_AGENTS_HOME`) | `AGENTS.md` |
| 3 | `project` | `<repo-root>…<cwd>` (nearest directory containing `.git` upwards from cwd) | `AGENTS.md`, `CLAUDE.md` then `AGENTS.local.md`, `CLAUDE.local.md` at each level |
| 4 | `session-nested` | Subdirectories reached by the model through fs tools inside the session | Same as row 3 |
| 5 | `plugin-extra` | Plugin config `extraAgentsRoots` + directories added on the Instruction sources page | `AGENTS.md`, `CLAUDE.md` (non-recursive) |

These numbers are **instruction read order** (1, 2, 3…), not skill source `rank` (100+, decides duplicate skill winners) and not system-prompt `order` (0 / 3050 / 10200). The host `agent-instructions` has neither numbering scheme; order comes only from discovery traversal, so the plugin does not reuse or imitate those values.

- The two user-level roots and the project chain each form an instruction chain with its own `maxBytes` budget; identical content within a candidate group is sent once.
- Separate page from Skill sources: instruction sources decide which instruction files are added to the prompt; skill sources decide which skills the model can see.
- Row 5 is added by the plugin: DSH does not read those locations itself, so the plugin sends them as **one durable user message wrapped in `<system-reminder>`** (the same shape the host uses for `~/.dsh/AGENTS.md`), with `Instructions from: <absolute path>` section headers and placed right after the host instruction message. It is sent only on first use or when content/file set changes: updates use `Updated instructions from:`, removals or disables use `Instructions removed:`; it is not re-sent every turn. Directories must be existing absolute paths, validated on save; entries from the deployment `extraAgentsRoots` are read-only and cannot be removed.
- **Deduplication**: `~/.dsh/AGENTS.md` may be a symlink to `~/.agents/AGENTS.md` or a copy with identical content; appended roots may also contain the same file. Identity is decided by real path (symlinks resolved) and trimmed content; the first wins and each file is sent once (the host dedupes within a group, the plugin across the whole chain). In the session drawer these files are **linked in the UI** (selecting any one enables the whole group), and each group shows only the copy actually sent (the leader; its checkbox and read order are used for the group). "Merged N files" expands the overlay that lists the sent copy and the other "not sent separately" paths — the host behavior is unchanged, only made explainable.
- Session-level toggles remain per file: the session drawer's `AGENTS.md` section is grouped by read order (group headers toggle the whole group); unchecking a file (including appended ones) stops sending it.
- **Whole-source exclusion**: each source card on this page has "Exclude this source", saved into global settings `disabledInstructionSources`. The host still reads these locations; the plugin removes the corresponding instruction sections from the `agent/pre-step` messages on every request (`session-nested` covers dynamic reads not present in the baseline list), so the model never sees them. Content already in the session history is not retroactively removed. Global exclusion takes precedence over per-file toggles in the session drawer and scope layers: excluded files are shown as uncheckable in both places and come back when the global exclusion is removed.

## Data and security

- Data directory: `$DSH_HOME/prompt-scope/` (default `~/.dsh/prompt-scope/`), overridable with `storageDir` (absolute path required; a relative path fails at load time).
  - `prompts/<id>.json`, `plans/<id>.json`, `layers/<scope>-<key>.json`, `settings.json`, `state.json`, `skill-installs.json`, `skills/<skill name>/SKILL.md`, `trash/`, `backups/`.
- All writes use `temp file + rename` atomic replacement, keeping the latest `maxBackups` versions.
- Old-data compatibility: on startup `presets/` is migrated to `plans/`, layer field `presetId` to `planId`, and trash `preset-*` references to `plan-*`; the migration is idempotent, failed files are kept with a warning, and it is not affected by the `locked` read-only switch.
- `overrides.promptAppend` is writable only on session layers: workspace/global writes are rejected (`bad-request`) and the field is ignored when merging; leftover values in old layer files are treated as invalid data and not migrated.
- The plugin does not modify `~/.agents/AGENTS.md` or the profile `cordis.patch.yml`, and sends no plugin data to third parties; requests go only to Skills markets / GitHub skill libraries the user added when browsing or installing, with no telemetry.
- The management route `/api/prompt-scope` is registered on the host's shared `/api` channel: Host/Origin checks + browser cookie authentication + owner principal only.
- Path arguments are slug-validated and checked against traversal; no telemetry.

## Configuration

| Field | Default | Description |
|---|---|---|
| `storageDir` | `""` | Data directory; empty means `$DSH_HOME/prompt-scope`, must be absolute. When set outside `$DSH_HOME`, the plugin cannot confirm that data and sessions belong to the same Home, so orphaned-session detection/cleanup degrades to "cannot confirm yet" |
| `promptMode` | `append` | Compatibility fallback for the old injection mode; new prompts use the profile's three-slot `placement` |
| `exposeTools` | `false` | Reserved: expose management tools to the model (not implemented yet; see limitations) |
| `maxBackups` | `5` | Number of backups kept per data file (0..100) |
| `locked` | `false` | Read-only mode: the UI can view, writes are rejected |
| `ignoreAgentsMd` | `true` | Deprecated (kept for compatibility): instruction files use the session panel's "Preview instructions"; prompt preview contains system sections only |
| `sessionCacheMax` | `200` | Session state cache size (reserved; files are read on demand) |
| `disabledSkillSources` | `[]` | Skill sources excluded from the catalog (e.g. `user-agents`) |
| `disabledInstructionSources` | `[]` | Instruction sources excluded from what the model sees (e.g. `user-dsh`, `project`) |
| `extraSkillRoots` | `[]` | Additional user skill roots (absolute paths) |
| `extraAgentsRoots` | `[]` | Additional instruction directories (absolute paths; top-level `AGENTS.md` / `CLAUDE.md`) |
| `pendingSelectionTtlMs` | `120000` | Lifetime of a pre-conversation pending selection |

The Skill sources page writes `skillRoots` / `disabledSkillSources` into
`$DSH_HOME/prompt-scope/settings.json`; the Instruction sources page writes `agentsRoots` /
`disabledInstructionSources`. Exclusions override deployment config; custom roots are appended
after `extraSkillRoots` / `extraAgentsRoots` (deduplicated). Saving validates absolute paths,
directory existence and source labels, and invalidates the catalog. Each page saves only its own
fields, so neither clears the other.
The Skills market page writes its source list into the same `settings.json` under `skillMarkets`
(partial field update, so other pages' fields are preserved); records are normalized and
deduplicated, and a local library directory is not required to exist at save time.

## System-prompt slots

A persona profile no longer has a single "injection mode" switch. It has **three independent slots that can be active at the same time**, each with its own body (template variables such as `{{cwd}}` are supported in all of them).

> The first half of this section (table and states) uses UI language; "How it works" uses DSH internals.
> The difference is intentional: docs explain the mechanism, the UI describes the result.

| Slot | Section / order | Available states | Meaning |
|---|---|---|---|
| Persona prefix | `deployment:persona-prefix` / **0** | keep / remove / custom | Overrides DSH's opening identity statement (web deployments default to `You are a coding agent powered by the {{model}} model.`) |
| Standalone section | `prompt-scope:profile` / **3050** | empty / filled | A brand-new system-prompt section owned by the plugin, between tool guidance and MCP sections |
| Persona suffix | `deployment:persona-suffix` / **10200** | keep / remove / custom | Overrides DSH's closing persona note (empty by default) |

- **keep** = do not register a same-named section, so the DSH value applies; **remove** = register a same-named empty section so the slot sends nothing; **custom/filled** = register a same-named section with its own body.
- The three slots are **independent and can be active together**; changes apply to the current session only and switching back to keep restores the DSH values.
- The legacy four-state `mode` is idempotently migrated on load (body goes into the 3050 slot; the old mode sets the 0/10200 remove states), keeping behavior unchanged.

## How it works

- **Prompt slots**: DSH assembles the system prompt by order. Each session can customize three independent positions in its agent scope (see above); text is read live on every assembly and applies before the session is frozen. All three use `systemPrompt.section()` same-name overriding: `keep` = not registered (host value applies), `remove` = empty same-name section (DSH retracts the admitted instruction), `custom/filled` = same-name section with the slot body. Other sections (identity, tool guidance, MCP) are untouched. Order rationale: `docs/development-guide.md` §2.1 and §4.4.
- **Skill reading**: `skills.snapshot({ cwd, scope: scopeParentOf(agent) })`. The parent scope covers the global layer and the Agent preset layer (all DSH skill roots) while avoiding the plugin's own mask provider — passing `scope: agent` would read the plugin and recurse.
- **Skill filtering**: the plugin registers a skill provider in agent scope: ① for host-visible skills disabled in this session it returns a same-named mask candidate (`modelInvocable=false` / `userInvocable=false`); ② skills from directories DSH does not cover (per-cwd `.agents/skills`, user roots) are returned as additional candidates and masked by session toggles. `dsh-tool-skill`'s catalog, the `skill` tool and the `/` menu all use this field, so all three are filtered without rewriting host prompts.
- **Catalog cache invalidation**: after saving/restoring session capabilities or changing skill sources, the host clears the scan cache, invalidates active sessions' skill providers and emits `agent-preset/selected`, so the Web Client drops its per-session `skills/list` cache and the `/` menu refreshes without a page reload.
- **MCP filtering**: the `system-prompt/assemble` waterfall blanks the `mcp:<server>` and `mcp:<server>:tools` sections of disabled servers (keeping names so DSH emits a retraction); agent-scope `tools.restrict({ deny })` hides disabled tool schemas; `tools.guard()` rejects calls to disabled tools as a fallback. The panel and deny list are computed from the agent's parent scope (global + preset layer), so preset-registered MCP is visible and manageable and the plugin never reads its own restrict. The plugin does not mount or unmount host-registered MCP servers; project `.mcp.json` is the explicit session-level exception.
- **Sub-agent and ordinary-fork inheritance**: on `agent/created`, every derived session (sub-agent, side, rewind, and top-level ordinary fork) without its own session layer copies the direct parent's session layer (`planId` + `overrides` + `derived`); if the parent is frozen the snapshot and freeze marker are copied too. A header that carries `parentSession` is used directly; an ordinary fork's header carries no source (since DSH 0.3.0-rc.2), so the plugin wraps the running `sessionData.create` and records the `child → parent` mapping from `options.parentSource`, consumed once at takeover. If the parent is itself a derived session, it already copied its parent, so the whole chain propagates; a sub-session that saves before freezing writes its own layer and diverges. Copying happens before scoped registration so the first assembly and MCP restrict already see it. `session.prepare` pending selections belong to top-level new sessions only and are not consumed by sub-agents in the same cwd.
- **Preview**: "Preview prompt" submits the draft through `preview.prompt`; the host temporarily assembles with `withDraftConfig()` (no session layer write) and runs the real `ctx.systemPrompt.assemble({ scope: agent, agent })` instead of inventing a local approximation; durable user messages such as `AGENTS.md` are restored from session history.
- **Lifecycle**: every registration goes through scope/effect; unloading an Agent or the plugin leaves no residue.

## Uninstall and cleanup

```sh
dsh plugin --profile web remove dsh-prompt-scope
```

After uninstalling, the data directory stays on disk but is no longer loaded. The panel's "Purge data" (confirmation required) or manually deleting `$DSH_HOME/prompt-scope/` removes it.

## Development

```sh
pnpm install
pnpm run build        # produces lib/index.js and lib/client.js
pnpm run typecheck
pnpm test             # contract, storage, merge and client contract tests
pnpm run test:client  # build, then verify client artifact contracts
pnpm run accept       # full real-host acceptance (isolated temporary profile, ~2–3 minutes)
```

- `docs/requirements.md` — product requirements (behavior contract and acceptance basis).
- `docs/design.md` — technical design and implementation contract (data model / scope merge / scoped runtime / HTTP ops / client slots / engineering contract).
- `docs/acceptance.md` — acceptance criteria, automated checks, manual steps, regression log and pre-release checklist.
- `docs/development-guide.md` — DSH mechanics, visible scope, numbering discipline and customization boundaries.

The docs above are currently written in Chinese.

## Known limitations

- Already-registered MCP is session-level subtraction only (tool schema / instructions / call interception); project `.mcp.json` can be explicitly mounted per session (see above), but OAuth/credentials are not managed and the host MCP config is not rewritten. Only servers currently visible to the host appear; the provider may be any plugin or an official connector.
- Under presets such as `minimal` that do not mount `tool-skill`, the plugin's skill toggles do not change what the model can do.
- "Preview prompt" requires a live session already taken over by the plugin (real assembly needs an active Agent and the plugin's contribution); a non-running session can preview a single persona profile, or project a workspace/global layer under Scopes (plugin-contributed sections only, not a real assembly).
- Pre-conversation selection is based on an in-memory pending record (first new session in the same cwd wins); creating several sessions concurrently in one workspace may mismatch — create one new session per workspace at a time.
- `exposeTools` (`pscope_*` model tools) is reserved and not implemented yet.
- The Skills market currently supports skills.sh-compatible markets (built in: skills.sh, SkillsMP and
  Tessl Registry), public GitHub repositories and local directories; Skills Directory, LobeHub Skills and
  other platforms are not adapted yet, and private repositories, non-GitHub Git hosts and authenticated
  markets are not supported yet. GitHub and SkillsMP use unauthenticated APIs, so frequent refreshes may
  hit rate limits.
- Market and library content is third-party prompt text; installing only places files in the plugin
  directory. Add only trusted sources and control visibility through per-session toggles.
- Configuration changes apply from the next request before the session is frozen; after freezing they are read-only. History messages are never rewritten or replayed.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 aaronlei.
