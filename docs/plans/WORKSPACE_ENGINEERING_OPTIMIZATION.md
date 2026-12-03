# Workspace Engineering & Optimization Plan

**Status:** W0 baseline captured; remediation in progress — 2026-12-02
**Owner:** DevKit as the user-facing workspace/control plane; each connected project retains its own implementation and runtime ownership
**Scope:** DevKit, MCPWorkers, Multi-AI Aggregator, development tooling and agent workflows, approved MCP/Skills integrations, and connected workspace services
**Roadmap relationship:** Mandatory readiness phase before resuming the next planned DevKit feature (F-10 Port Inspector). This plan does not replace or reorder the existing product feature sequence.

## 1. Purpose

Before expanding product functionality, establish that the current development workspace and its engineering workflow are understandable, reliable, secure, maintainable and efficient enough to support further growth.

The goal is not an abstract audit or a rewrite. The goal is to find and correct evidenced defects, unnecessary complexity, fragile boundaries, repetitive manual work and usability problems while preserving current behavior and user data.

The phase is complete only when its exit criteria are supported by reproducible evidence. A document saying that a system is reliable is not evidence that it is reliable.

## 2. Temporary delivery policy

Until this phase passes its exit gate:

- Pause starting new product features. Existing planned features remain in the Roadmap; F-10 is the next feature after this phase.
- Continue necessary bug fixes, security fixes, data-loss prevention and work required to keep existing integrations operational.
- Prefer read-only investigation first. Do not modify a repository until its current branch, working tree, active changes and ownership are understood.
- Do not turn the review into a rewrite, broad dependency migration or tooling collection exercise.
- Do not add a new MCP, Skill, service, index or memory system without identifying a measured gap that existing tools cannot reasonably cover.
- Preserve user changes, untracked work, active branches, PRs and existing runtime state.
- Existing LocalMCP and LocalMCP-Tunnel installations, configuration, profiles and live processes are explicitly out of scope for modification. Chat2Agent remains excluded from active deployment and operational acceptance unless the user explicitly changes that decision.
- Do not infer process ownership from a port, endpoint or PID alone. Do not stop or reconfigure externally owned resources.
- Do not run destructive Git operations, mass cleanup, force-pushes, merges or data deletion without explicit authorization.
- Use local focused validation by default; do not initiate GitHub Actions for routine checks.
- Use Conventional Commits and update existing source-of-truth documents rather than creating duplicate documentation.

## 3. Systems in scope

| System / area | Review responsibility | Boundary |
| --- | --- | --- |
| DevKit | Product architecture, Control Plane, UI/UX, project/service visibility, configuration, integration contracts and diagnostics | Must not absorb Worker execution or provider orchestration |
| MCPWorkers | Worker Definitions/Instances, provisioning, Manager/Worker lifecycle, MCP runtime/transport contracts, authorization and observability | Owns Worker runtime and lifecycle |
| Multi-AI Aggregator | Provider adapters, browser bridge, task orchestration, synthesis, cancellation, timeouts and result ownership | Owns model/provider orchestration |
| Development infrastructure | MCP/Skills used by agents, repository context, code navigation, static analysis, tests, GitHub workflow and agent instructions | Existing LocalMCP / LocalMCP-Tunnel environment is protected |
| Connected workspace services | Karakeep, Obsidian, GitHub and other explicitly connected systems | Respect each service's data and lifecycle ownership |
| Human/agent workflow | Task intake, context preparation, implementation, delegation, verification, handoff and documentation | Default to one focused agent/workstream; parallelize only when useful |

### 3.1 Initial workspace baseline — 2026-12-02

**Status:** Initial W0 inventory snapshot captured. Subsequent remediation and current verification are recorded in the finding table below; this snapshot remains historical evidence, not a completed health assessment.

- **DevKit:** `main` is synchronized with `origin/main` and clean. The current accepted baseline includes Stage 2 and the MP-05 package-provisioning acceptance follow-up. Product feature delivery remains paused; F-10 is still next after the readiness gate.
- **MCPWorkers:** local `main` is at `9587bee`, thirteen commits behind `origin/main` (`529a10d`). The primary worktree is on clean branch `feat/deepseek-agent-desktop-file`, two commits ahead of local `main` and thirteen behind `origin/main`; commit `5408761` adds guarded Desktop file creation and local commit `7c677d4` fixes its UTF-8 byte limit. It has no PR and is not integrated. Its focused checks pass: DeepSeek Desktop 58/58 tests and CLI 31/31. A separate worktree is now on `feat/deepseek-tool-router-auth`, based on `origin/main` (`529a10d`), with seven modified tracked files for current DeepSeek Bridge/auth work; these changes were not modified or tested during this pass. The merged MP09 baseline includes the production `createToolRouterService` composition root, standalone CLI/caller management, Manager catalog/credential adapters, caller authorization and durable audit. It runs as a separate process using Manager paths and Secret Provider; Manager-owned process lifecycle and DevKit control-plane integration remain open. Tool Router TypeScript checks and 26/26 tests passed before PR #27 was merged. Live native account sign-in, live native Messages Tool Calling, combined Manager-owned installed-package + live Desktop E2E, and upgrade/rollback acceptance remain open. DeepSeek package activation and production cutover remain disabled.
- **Multi-AI Aggregator:** the `main` worktree contains pre-existing uncommitted provider-runtime changes and many new tests/docs; all are preserved. `npm run typecheck` passes and `git diff --check` passes. The full security test script was not run because it begins with `npm run build`, whose `clean` step deletes existing `dist-electron` and `artifacts/build` outputs; those were not assumed disposable. Provider profile persistence still uses one fixed `.tmp` path without a serialized mutation queue, and API-key entry remains in React form state before crossing preload IPC; main-process persistence uses Electron `safeStorage` encryption and API keys are not returned in provider summaries.
- **Where Guides Meet:** the `main` worktree contains pre-existing uncommitted API, authentication, persistence and favorites work; it remains untouched. `git diff --check`, Worker tests (15/15), Atlas tests (10/10) and Oxlint (0 warnings/errors) all pass. No deployment, D1 migration, seed, backup restore or production API mutation was performed.
- **LocalMCP and LocalMCP-Tunnel:** both contain pre-existing local changes and remain explicitly protected. No installation, configuration, profile, process or source file was modified.
- **Other workspace components:** the Web MCP Bridge repositories and N6 Control prototype were inventoried. The Zen Bridge worktree has a pre-existing manifest modification and remains untouched; the Chromium Bridge worktree was clean. N6 Control remains a static read-only prototype; its own documentation explicitly prohibits treating it as an installed or authenticated router control panel.
- **Worktrees:** one stale MCPWorkers worktree was preserved in a separate local-only archival commit and left clean; it was not pushed or proposed for integration because its contents predate current ownership and project-context safeguards. The DeepSeek Desktop feature branch is clean but unsubmitted and thirteen commits behind current `origin/main`; the MP09 worktree is now on an active DeepSeek Bridge/auth branch with seven modified tracked files. The earlier Tool Router CLI branch and its failed-handshake cleanup were merged via PR #27. Aggregator, Where Guides Meet, LocalMCP, LocalMCP-Tunnel and Zen Bridge retain their pre-existing dirty changes. No active changes were cleaned, reset or stashed.
- **GitHub PRs:** MCPWorkers #17 and Tool Router PRs #23–#27 are integrated; #27 adds the standalone Tool Router service and caller CLI, including failed-handshake cleanup. No open MCPWorkers PRs were found. The current DeepSeek Desktop feature branch and active DeepSeek Bridge/auth worktree have no PR; their latest changes remain local. No open PRs were found in Multi-AI Aggregator or Where Guides Meet. DevKit #29 remains the draft PR carrying this baseline.
- **Agent tooling:** the current tool session exposes Computer, Context7 and Playwright MCP servers, plus focused audit, development, Git, testing and UI Skills. CodeGraph is not exposed in this session's active tool list; this observation does not establish whether a separate local installation exists.
- **Connected services:** at the initial check, Karakeep's three Docker services were running and the web service reported healthy. A later read-only probe found no Docker Desktop process and `com.docker.service` stopped; current container state is unknown. Compose publishes Karakeep on all host interfaces, and the shared Docker Desktop Backend firewall rule allows all TCP/UDP ports from any remote address on Private networks; this is inactive while Docker is stopped but should be reviewed before the next start. No prune, volume cleanup, import, restart or stop action was performed.
- **Workspace launcher:** the root `services.ps1` has fail-closed guards for aggregate `start`/`stop` (including omitted `Service`, which defaults to `all`) and for explicit Chat2Agent `start`/`stop`. Its help no longer advertises those unsafe commands. Chat2Agent status remains read-only. Explicit LocalMCP and Tunnel commands remain available, but this audit never invoked them.

#### Initial evidence requiring focused follow-up

These are preliminary findings from source inspection. They are not yet a complete P0–P3 backlog and must be revalidated against the exact working-tree revision before remediation.

| Ref | Preliminary priority | Evidence | Follow-up |
|---|---|---|---|
| W0-01 | P1 — operational reliability | Latest read-only check: Docker Desktop reports `karakeep-web-1` healthy, with `karakeep-meilisearch-1` and `karakeep-chrome-1` running; `com.docker.service` itself reports STOPPED while Docker Desktop processes remain present. The Karakeep volume on `X:` has 1.31 GB free; `db.db` is 104,464,384 bytes and `queue.db` is 2,940,928 bytes. The assets tree size could not be established within the bounded inventory attempt. `X:\Karakeep\data` contains the live `db.db`, `queue.db` and assets tree. No independent Karakeep database/media backup was verified in the inspected locations. | Still open. The migration folder contains the Shiori source backup/export, not a Karakeep backup; the Meilisearch dumps directory is empty, and no Karakeep backup directory was found in the inspected backup locations. `C:` has 22.5 GB free, but its at-rest encryption status was not verified, so no data was copied. Obtain an independent encrypted backup destination with sufficient capacity, then create a transaction-consistent SQLite backup, copy the assets tree, preserve/rebuild the Meilisearch index as documented, record checksums and test restore into an isolated location. Do not copy private Karakeep data to `C:` until its encryption is verified. Do not stop/restart the running containers or modify Docker/firewall state as part of this backup task. |
| W0-02 | P1 — security contract (mitigated locally; uncommitted) | The initial Aggregator provider-runtime UI stored the raw API key in React state. In the active uncommitted worktree, the password field is now uncontrolled through a ref; the key is read only in the submit handler and the input is cleared before IPC. No `form.apiKey` state remains. A static regression test guards this boundary. | Keep the main-process `safeStorage` path and ensure secrets are never returned in provider summaries. Focused provider verification: typecheck passed and 27/27 provider tests passed. Changes remain local in the pre-existing dirty Aggregator worktree; do not stage or commit unrelated files. The repository has no lint script or ESLint flat config, so lint was unavailable. |
| W0-03 | P1 — data integrity (mitigated locally; uncommitted) | `ProviderService.save/remove` originally shared one fixed `.tmp` path and had no mutation queue, allowing concurrent operations to race and lose updates. | In the active uncommitted Aggregator worktree, save/remove now run through one serialized mutation queue; persistence uses a PID/UUID temporary path created exclusively, atomic rename and failure cleanup. A failed write restores the previous runtime adapter. `dispose` waits for queued writes, and conflicting refresh/edit/remove/form actions are disabled while a mutation is in flight. A delayed-persistence regression test covers concurrent save/remove and reload durability. Typecheck passed; 27/27 provider tests passed. Changes remain local in the pre-existing dirty worktree; do not stage or commit unrelated files. |
| W0-04 | P2 — documentation integrity (resolved; WGM PR #1 merged) | README, content model, Telegram setup and Cloudflare deployment docs incorrectly described the Worker as launch-only and claimed that users, content and authenticated endpoints were not persisted. The committed frontend still uses checked-in Atlas/Guide fixtures; a separate user worktree contains uncommitted UI/API integration work. | Merged [Where Guides Meet PR #1](https://github.com/Ten-Dark/where-guides-meet/pull/1). Docs now match the committed mainline: Telegram initData validation, one-hour sessions, D1 user/knowledge/favorites/preferences persistence, and fixture-based UI are distinguished explicitly. The active dirty main worktree was not touched or staged. |
| W0-05 | P1 — operational safety (mitigated locally) | The root `services.ps1` defaulted `Service` to `all`, so even `services.ps1 start` or `stop` invoked aggregate behavior. `start all` could partially start LocalMCP before failing on the missing/retired Chat2Agent directory; `stop all` could stop LocalMCP before the missing Chat2Agent `stop.bat` threw. | A backup was created before editing. Early guards now make explicit and implicit aggregate `start`/`stop` fail before any service function runs, and block explicit Chat2Agent `start`/`stop` because that integration is retired and must not be reactivated. Help text was updated; Chat2Agent status remains read-only. PowerShell parser validation passed; aggregate/default and Chat2Agent start/stop cases all returned the guard error; help exits successfully. Explicit active per-service commands remain unchanged. No LocalMCP/LocalMCP-Tunnel process was started or stopped. |
| W0-06 | P2 — UX verification (visual pass complete; packaged keyboard/accessibility follow-up remains) | The visual pass means opening the actual Electron development window at 800×600, 900×700, 1024×768 and 1280×800 and checking layout/overflow. It exposed a Home recent-list overflow caused by an undefined layout utility and a Karakeep header flex-collapse that rendered its URL vertically at narrow widths. The keyboard pass means navigating without the mouse: a Playwright renderer walkthrough verified sequential Tab focus, Ctrl+K command-palette opening and Escape closing. | Fixed Home's responsive grid/recent-list layout and the Karakeep header wrapping. Home and Storage focused tests pass 30/30. Full `npm run check` passes: ESLint, TypeScript and 662 tests across 66 files (1 skipped). A Windows x64 production build and isolated MCPWorkers Manager / Tool Router caller sidecar smoke tests also pass. Packaged-app keyboard validation and formal accessibility conformance remain deferred; no WCAG conformance is claimed. |
| W0-07 | P3 — simplification | `LocalIntegrationsManager` persists the Projects root and returns an empty integration list; `integration-ipc` separately composes `MultiAggregatorManager` status. Its comment says MCP server and Worker lifecycle are exclusively managed through MCPWorkers, although the retained Stage 2 direct-connection exception is owned by `McpHubManager`. | Consider a behavior-preserving rename to a workspace-settings store and correct the ownership comment so direct MCP connection lifecycle is not confused with MCPWorkers Worker lifecycle; check IPC/UI compatibility and all call sites first. |
| W0-08 | P2 — development workflow (resolved; WGM PR #1 merged) | Vite previously hardcoded the production Worker origin, while production CORS allowed only the configured Pages origin; local UI development had no isolated Worker/D1 path. | Merged [Where Guides Meet PR #1](https://github.com/Ten-Dark/where-guides-meet/pull/1). Vite development now targets a loopback-only Worker; production always uses the fixed trusted Worker origin and the local origin is absent from the production bundle. Default migrations/seeds use local D1; production writes require explicit `:remote` commands. Verified local migration (12 commands), seed (53 commands; 52 documents), CORS preflight (204), knowledge read (200), synthetic Telegram HMAC auth (200) and session verification (200). Used a local test token and synthetic initData only; no production D1 or live Telegram account was accessed. The active dirty main worktree was preserved. |
| W0-09 | P2 — architecture / service lifecycle integration | The MCPWorkers Tool Router service exists under `platform/tool-router` and its `main.ts` exposes `serve`; the DevKit build script currently bundles only `caller-admin-cli.ts` as `mcpworkers-tool-router/main.js`. DevKit already provisions per-profile callers, stores caller tokens with OS-backed encryption and delivers them to Aggregator Main Process through the control pipe. It has no separate Router process runtime or service health/ownership lifecycle. The Windows process-control provider declares `gracefulShutdown: false`, so a safe Router shutdown requires a dedicated MCPWorkers named-pipe handshake rather than relying on force termination. | Process/credential contract accepted in [ADR-0005](../architecture/decisions/ADR-0005-devkit-tool-router-runtime.md). Implementation remains open: package a separate Router service entrypoint without changing the caller CLI path; add the Router shutdown-pipe handshake in MCPWorkers; implement a dedicated DevKit Runtime/adapter with fixed loopback endpoints, validated shared data root and independent health/ownership; start only after Manager readiness and stop Router before a DevKit-owned Manager. Never stop an external Manager or an unverified Router process. Keep the Manager `workers.read` KeePassXC reference inside the MCPWorkers Secret Provider boundary; DevKit must not receive the raw token. Generic MCP-server package provisioning remains separate. |


#### W0-09 implementation contract and sequencing — 2026-12-03

The process/credential boundary is now formalized in [ADR-0005](../architecture/decisions/ADR-0005-devkit-tool-router-runtime.md). This authorizes only DevKit supervision of a Router process that DevKit itself starts; it does not transfer Tool Router implementation ownership, Manager internals or Worker lifecycle into DevKit.

Implementation must remain cross-repository and ordered:
1. MCPWorkers: add a session-scoped named-pipe shutdown handshake to the Tool Router service entrypoint. Windows process control cannot request graceful shutdown through its current provider; force termination alone is insufficient for reliable MCP session and audit cleanup. Tracked in [MCPWorkers issue #40](https://github.com/Ten-Dark/MCPWorkers/issues/40).
2. DevKit packaging: preserve the existing `mcpworkers-tool-router/main.js` caller-admin CLI consumed by the caller provisioner; add a separate bundled service artifact (for example `service.mjs`) from MCPWorkers `platform/tool-router/src/main.ts`.
3. DevKit runtime: add a separate `mcpworkers-tool-router` service definition/runtime/adapter. Require the compatible Manager API to be ready first; validate the already configured Manager data root; bind only to `127.0.0.1:43128`; probe `/healthz`; keep Worker availability diagnostics separate.
4. Credential handling: the Router process resolves its dedicated Manager external-client credential (exactly `workers.read`) through the MCPWorkers Secret Provider and explicit KeePassXC reference. DevKit does not read or pass the raw Manager token. Existing per-profile caller tokens remain in the DevKit OS-backed encrypted store and are sent only over the existing Main Process-to-Aggregator control pipe.
5. Shutdown: close Aggregator MCP sessions, stop the DevKit-owned Router, then stop the Manager only if DevKit started it and still verifies ownership. If Manager is external, leave it running. Unknown ownership and port conflicts fail closed.

The local workspace command service was unavailable during this documentation pass, and no repository clone was mounted in the execution container. Therefore no runtime code has been changed or claimed as validated. The implementation must begin only when focused local build/test execution is available; do not substitute unvalidated GitHub-only code edits or trigger CI.

### 3.2 Implemented ownership boundaries observed in source

This is the current implementation map, not a proposal for a new architecture:

- **DevKit — desktop control plane:** owns the Electron shell, renderer/preload/main IPC boundary, workspace settings, the retained Stage 2 direct MCP Hub connection path (stdio/Streamable HTTP), and the Obsidian storage adapter. That direct path is a compatibility exception; new local package/runtime integrations target MCPWorkers. DevKit's MCPWorkers client is a control-plane client and does not own Worker internals. The Multi-AI Aggregator integration remains a separate executable launch/stop integration.
- **MCPWorkers Manager — Worker control plane:** owns Worker Definitions and Instances, Worker package store/provisioning, runtime configuration, credential references, health/status and lifecycle/activation operations. This is distinct from the still-unimplemented generic MCP-server package-provisioning and tool-transport contracts. Its HTTP API binds to IPv4 loopback. The health endpoint is intentionally public for readiness; other API routes require the Manager token or a scoped external-client token, and browser-originated requests are rejected.
- **MCPWorkers Workers — provider/runtime layer:** provider-specific execution stays inside each Worker. The DeepSeek Desktop Bridge exposes its MCP HTTP endpoint on `127.0.0.1`, rejects requests carrying a browser Origin, and has a separate stdio proxy. Its Agent runtime/tool registry is distinct from the Manager; file writes and command execution are disabled unless explicitly enabled for a run.
- **Process ownership:** DevKit treats a Manager it started and can still identify as managed. A compatible Manager found externally is attached as external. If process ownership becomes unobservable or cannot be verified, DevKit blocks termination rather than guessing. This boundary must remain intact in future simplification work.
- **Multi-AI Aggregator:** remains an independent Electron application. Its existing Zen/browser bridge and the new provider-runtime work belong to the Aggregator; DevKit does not own those provider sessions or Worker lifecycle. The new API provider runtime is still uncommitted and must not be treated as an accepted DevKit integration.
- **Where Guides Meet:** remains a separate React/Telegram Mini App with a Cloudflare Worker API and D1 persistence. Its current API/authentication/favorites integration is still in an uncommitted worktree; it is not part of the DevKit or MCPWorkers control plane.
- **Karakeep:** remains an independently operated Docker Compose service (web, browser and Meilisearch) with bind-mounted data. DevKit currently exposes connection/status/disconnect only; its IPC contract deliberately has no Karakeep bookmark list/search/read methods. LocalMCP-Tunnel's separate Karakeep access policy remains independently owned. Karakeep is observed as a connected workspace service, not silently adopted into DevKit process ownership. Storage and recovery checks are separate operational work.
- **LocalMCP / LocalMCP-Tunnel:** remain protected, independently maintained runtime/tooling components. MCPWorkers adapters can integrate with them, but the current installations, configurations, profiles and processes are not available for opportunistic refactoring.
- **N6 Control:** remains a static read-only prototype with no backend, authentication or router integration. It is not an active control-plane dependency.

| W0-10 | P2 — bounded resource use (resolved; MCPWorkers PR #31 merged) | The Tool Router now caps raw `tools/list` and `tools/call` HTTP response bodies before MCP SDK parsing/buffering. It also limits each tool definition to 64 KiB, schema nesting to 32 levels, and each Worker catalog to 1 MiB; oversized catalogs fail closed without publishing partial tools. The exact serialized-result limit remains as a second check after parsing. If the transport cap is exceeded after dispatch, the result is `OUTCOME_UNKNOWN` to prevent unsafe retries. | Merged PR #31: https://github.com/Ten-Dark/MCPWorkers/pull/31. Verification recorded by the merged PR: Tool Router check/build and 38/38 tests passed; the broader Worker Manager and DeepSeek Desktop validations also passed. |
| W0-11 | P2 — discovery reliability (resolved; MCPWorkers PR #31 merged) | Current main now discovers Workers concurrently with a cap (default 8, maximum 16), applies a per-Worker deadline (default 5 seconds; configurable from 100 ms to 30 seconds), and reports partial-discovery diagnostics in MCP `_meta`. PR #31 adds the authenticated `GET /health/workers` endpoint with sanitized per-Worker status, visible tool count and elapsed time. | Merged PR #31: https://github.com/Ten-Dark/MCPWorkers/pull/31. Discovery remains bounded by concurrency and per-Worker deadlines; total latency still depends on the number of eligible Workers. |
| W0-12 | P2 — resource lifecycle (resolved in current main) | Current MCPWorkers `origin/main` now reserves pending session capacity before awaiting MCP initialization and expires idle sessions. The existing HTTP security tests cover the capacity and idle-expiry behavior; PR #31 preserves these protections while adding adjacent established-session authorization tests. | Revalidated against current main during PR #31 synchronization. No additional code change required for this finding. |
| W0-13 | P2 — security regression coverage (mitigated; local-only token lifetime policy accepted) | PR #31 adds HTTP integration tests proving that a different caller cannot reuse an established MCP session (403) and that a revoked token cannot continue using an existing session (401). Existing tests cover Origin rejection, body limits, redirects, token hashing, allowlists and authorization. The Tool Router binds to `127.0.0.1` by default; caller records persist only SHA-256 token hashes, DevKit stores caller tokens with Electron `safeStorage`, and each caller is restricted to an explicit tool allowlist with durable call auditing. | Policy decision: Tool Router caller tokens do not have automatic time-based expiry in the single-user, loopback-only MVP, avoiding silent loss of local integrations. Tokens remain valid until explicitly revoked. Rotate on suspected compromise, owner/account change or trust-boundary change by provisioning a replacement caller, updating its encrypted DevKit reference and allowlist, verifying the new route, then revoking the old caller. This is an accepted P2 limitation, not a claim that automated expiry/rotation UX exists. Merged PR #31: https://github.com/Ten-Dark/MCPWorkers/pull/31. |

| W0-14 | P2 — permission scope (explicitly deferred) | Commit `5408761` on the unsubmitted `feat/deepseek-agent-desktop-file` branch adds `create_desktop_file`, which writes outside the configured workspace root but maps availability to the existing `allowWrites` flag. The prompt and tool description disclose the Desktop exception; tests prove it is denied when `allowWrites=false` and cannot overwrite existing files. The permission still combines workspace writes and Desktop creation. | Decision: do not ship or integrate Desktop file creation in the current product scope. The feature remains on its unsubmitted branch and is unavailable in the accepted mainline. If reactivated, it must receive a separate explicit per-run permission and UI disclosure; `allowWrites` alone must not authorize writes outside the configured workspace. This is a deliberate deferral, not an accepted permission expansion. |
| W0-15 | P2 — input/resource bound (deferred with W0-14) | The same unsubmitted Desktop-file feature branch contains the UTF-8 byte-limit correction (`Buffer.byteLength(content, 'utf8')`) and exact-limit / multibyte-over-limit tests. The feature is not present in the accepted mainline. | Keep the fix and tests with the deferred feature branch. If W0-14 is reopened, rebase and rerun the focused checks before any integration. No change to current mainline behavior is required while the capability remains unshipped. |
| W0-16 | P2 — network exposure (unresolved; scoped-change attempt rejected) | Karakeep Compose publishes `3001:3000` without a host-IP restriction. Two enabled inbound `Docker Desktop Backend` rules (TCP/UDP, Private profile) allow any remote address and any port. LAN access is required by the existing Android setup, so binding only to loopback would break the phone's connection. At the latest check, the Docker Desktop UI process was running but `com.docker.service` was stopped; active container exposure was not confirmed. Attempting to change the rules' remote address to `LocalSubnet` was rejected by Windows because these are special `Query User` rules; no firewall rule was changed. | Preserve the LAN endpoint. Do not disable or replace the shared Docker rules until all published-container dependencies are inventoried. Design a supported, reversible firewall policy that scopes inbound Docker traffic to local subnets without breaking Android access; apply only after validating the exact rule mechanism. |
| W0-17 | P2 — operational status correctness (mitigated locally) | Karakeep's `stop.ps1` previously suppressed errors and always displayed “Karakeep stopped” even when `docker-compose stop` failed or Docker Engine was unavailable. | A backup was created, then the script was changed to verify Docker CLI/Engine availability, check the Compose exit code, and show success only after a successful stop. PowerShell parser validation passed and was re-run on 2026-12-02. The stop script was not executed and no container lifecycle action was performed. |
| W0-18 | P2 — control-channel framing (resolved; Aggregator PR #7 merged) | `ToolRouterControlChannel.onData` previously checked the 64 KiB limit only when no complete newline-delimited message was present. A chunk containing a valid complete request followed by an oversized unterminated fragment could bypass the limit. | Merged [Multi-AI Aggregator PR #7](https://github.com/Ten-Dark/Multi-Ai-Aggregator/pull/7). The remaining partial fragment is checked after complete messages are consumed; oversized input closes the channel. Regression tests cover trailing overflow, unterminated overflow, multiple messages and the exact boundary. PR-local build, typecheck and focused tests passed (6/6 control-channel; 10/10 client). |
| W0-19 | P2 — cancellation and queue isolation (resolved; Aggregator PR #8 merged) | A global serialized control-channel queue allowed one stalled profile connection or `tools/list` call to block disconnect, status and unrelated profile operations. | Merged [Multi-AI Aggregator PR #8](https://github.com/Ten-Dark/Multi-Ai-Aggregator/pull/8), closing issue #6. Dispatch is bounded (8 active, 64 queued), same-profile operations retain FIFO ordering, disconnect can abort pending initialization/discovery, and `tools/list` has a bounded timeout. PR-local security suite passed (136 tests), typecheck and diff checks passed. |

#### W0-09 progress — 2026-12-03

The MCPWorkers side of the graceful-shutdown contract is implemented in [MCPWorkers PR #43](https://github.com/Ten-Dark/MCPWorkers/pull/43), currently draft and not yet integrated. It adds the optional `DEVKIT_MCPWORKERS_TOOL_ROUTER_SHUTDOWN_PIPE` client handshake (`READY\n` / `shutdown\n`), bounded command validation, fail-closed disconnect handling and service cleanup. Local evidence on the isolated branch: Tool Router type checks passed, 52/52 tests passed and the package build passed. This is not yet end-to-end DevKit acceptance.

Remaining W0-09 work: preserve the existing caller-admin CLI artifact while packaging a separate Router service entrypoint; implement the dedicated DevKit Runtime/adapter and independent process/health/ownership registration; enforce Manager-before-Router startup and Aggregator-session → Router → DevKit-owned Manager shutdown; add development and packaged sidecar smoke tests. Do not treat PR #43 as accepted until it is integrated and the cross-repository checks pass.

### 3.3 Dependency map and known unknowns

```text
DevKit (Electron control plane)
  ├─ MCPWorkers Manager API v1 ── Worker Definitions / Instances / Worker package provisioning
  │    ├─ Worker adapters ── LocalMCP / LocalMCP-Tunnel (protected external runtimes)
  │    └─ DeepSeek Desktop Worker ── Desktop bridge + native Agent runtime
  ├─ MCP Hub ── retained Stage 2 direct stdio / Streamable HTTP connections
  ├─ Obsidian vault adapter ── read-only local vault access
  ├─ Karakeep adapter ── connection/status only
  └─ Multi-AI Aggregator adapter ── executable launch/stop only

Multi-AI Aggregator (independent Electron app)
  ├─ Zen browser bridge ── account-backed browser sessions
  └─ API provider runtime ── uncommitted worktree implementation

Where Guides Meet (independent Telegram Mini App)
  └─ React frontend ── Cloudflare Worker API ── D1

Karakeep (independent Docker Compose service)
  └─ Web ── browser/crawler ── Meilisearch + bind-mounted data

N6 Control ── static read-only prototype (no backend or router control)
```

**Known unknowns that remain open in W0:**

- Whether current Karakeep database/media backups exist outside the inspected root and migration folder; no current backup was verified there, and a broader recursive search timed out.
- The current internal state of LocalMCP and LocalMCP-Tunnel beyond read-only repository status and exposed tool/process inventory; deeper review is excluded until explicitly authorized.
- The deployed Where Guides Meet Worker revision, production D1 contents and whether the current uncommitted API/favorites work has been deployed.
- Live authenticated provider requests for the Aggregator's new API runtime; the active worktree was not rebuilt or exercised.
- Live DeepSeek native account sign-in and native Messages Tool Calling; combined installed-package + live Desktop E2E and upgrade/rollback acceptance.
- Manager-host composition, lifecycle ownership and DevKit control-plane integration for the merged MP09 Tool Router package; the generic MCP-server package-provisioning contract also remains open.
- DevKit manual visual walkthrough at multiple window sizes and formal accessibility conformance evidence.
- Cross-platform acceptance beyond the documented Windows 11 x64 baseline.

The current snapshot deliberately preserves all pre-existing dirty worktrees and protected runtime state. Repository-level remediation must wait until the owner and exact scope of each active change are clear.

The review must distinguish implemented, verified, accepted, planned, proposed, deferred and external capabilities. A roadmap entry or architecture proposal is not evidence of an implemented feature.

## 4. Review workstreams

### W0 — Workspace baseline and inventory

- Record repositories, remotes, branches, working-tree status, active PRs and in-progress changes.
- Map project boundaries, modules, entry points, public contracts, data ownership and runtime ownership.
- Inventory connected services, MCP servers, Skills, agent instructions, development tools and validation workflows.
- Record how critical services are started, stopped, checked and recovered, without changing their state.
- Identify undocumented manual steps and assumptions.
- Produce a compact workspace/dependency map and a list of unknowns.

**Output:** Workspace Baseline, with evidence and explicit exclusions.

### W1 — Architecture and ownership review

- Check whether responsibilities remain in the correct project and architectural plane.
- Find duplicated orchestration, runtime, configuration, credential or state ownership.
- Verify API boundaries, versioning, compatibility and error semantics.
- Examine dependency direction, cycles, hidden coupling and unnecessary cross-project coordination.
- Check whether proposed architecture is clearly separated from implemented contracts.

**Output:** Evidence-backed architecture findings and proposed decisions. Use ADRs only for durable decisions with meaningful compatibility, security, lifecycle or data consequences.

### W2 — Code quality and behavior-preserving simplification

- Identify duplicated code, dead paths, excessive indirection, oversized modules and unclear abstractions.
- Check error handling, type boundaries, state transitions, cancellation and cleanup.
- Identify brittle tests, missing regression coverage and test duplication.
- Prefer small, change-scoped refactors that reduce complexity without changing public behavior.
- Do not refactor merely for style or replace working systems without measured benefit.

**Output:** Prioritized refactoring candidates with affected modules, expected benefit, risk and regression strategy.

### W3 — Developer and agent workflow

- Review task intake, context selection, project instructions, agent profiles, delegation and handoff.
- Reduce repeated repository exploration and large-context loading through concise, maintained entry points.
- Make tool selection task-driven; avoid overlapping MCP/Skills systems.
- Standardize the smallest useful implementation loop: inspect → plan bounded change → implement → focused verification → review/handoff → update owning docs.
- Identify safe automation for repetitive checks, project status, diagnostics and evidence collection.
- Keep human approval for destructive, externally visible or high-impact actions.

**Output:** A practical workflow standard, automation candidates and measurable time/context/reliability baselines.

### W4 — Reliability, security and performance

- Verify startup, shutdown, reconnection, partial failure, timeout, cancellation, crash recovery and cleanup paths.
- Verify that unknown outcomes are not replayed automatically and that cancellation never affects a generation/task the system cannot prove it owns.
- Review authentication, least privilege, secret handling, filesystem/process boundaries and trust of third-party MCP/Skills.
- Measure startup time, memory/CPU use, test duration, agent context overhead and avoidable process duplication where relevant.
- Establish baselines before proposing performance changes.
- Review backup, restore, migration and rollback paths wherever user data or managed resources are involved.

**Output:** Reproducible reliability/security findings and measured performance opportunities.

### W5 — UX and operational usability

- Review implemented DevKit pages and real end-to-end user workflows, not placeholder screens.
- Check navigation, terminology, entity hierarchy, ownership transparency, status semantics, action consequences and recovery guidance.
- Check responsive behavior, accessibility basics, loading/empty/error states and responsiveness during long operations.
- Evaluate whether the workspace makes it clear what is working, broken, unavailable, external, managed and safe to operate.
- Verify common tasks from the user's perspective and record unnecessary steps or ambiguous decisions.

**Output:** A prioritized UX/operational usability backlog linked to the existing UX/UI Audit where applicable.

### W6 — Consolidated backlog and incremental improvements

Classify findings as: Defect, Simplification, Refactoring, Architecture, Performance, Automation, Reliability, Security or Usability.

Priority:
- **P0:** data-loss risk, critical security issue or severe system breakage.
- **P1:** major reliability, ownership, security, integration or workflow blocker.
- **P2:** substantial simplification, maintainability, efficiency or automation improvement.
- **P3:** minor polish or optional improvement.

Every finding must include:
1. Evidence and affected system/path.
2. Current behavior and why it is a problem.
3. Proposed change and expected outcome.
4. Risk, dependencies and estimated effort.
5. Validation and measurable acceptance criteria.
6. Whether it changes a public contract or user-visible behavior.

Implement improvements in small, independently verifiable batches. Re-check the relevant workflows after each batch.

**Output:** Workspace Engineering Health Report and prioritized optimization backlog.

## 5. Execution sequence

1. **Baseline (read-only):** map the workspace and preserve all current work.
2. **Architecture:** confirm ownership, contracts and dependency boundaries.
3. **Reliability/security:** inspect high-risk lifecycle, authorization, cancellation and data paths.
4. **Code and performance:** identify simplifications and measure meaningful bottlenecks.
5. **Workflow and usability:** test common developer/agent and user-facing tasks.
6. **Report and prioritize:** consolidate findings; do not create duplicate issue lists across documents.
7. **Incremental remediation:** resolve P0/P1 findings and selected P2 items with regression evidence.
8. **Readiness review:** run the exit-gate checks and publish the evidence summary.
9. **Resume product roadmap:** continue with F-10 Port Inspector, then F-11 Project Inspector, followed by the remaining stages in the existing order.

The baseline and review are not permission to modify every discovered system. Each change must have a clear owner, scope and authorization.

## 6. Required deliverables

- **Workspace Baseline:** repositories, active changes, project ownership, dependencies, services, tools and known unknowns.
- **Architecture & Dependency Map:** actual implemented boundaries separated from target/proposed architecture.
- **Workspace Engineering Health Report:** findings with evidence, severity, impact, risk and recommended action.
- **Refactoring and Simplification Backlog:** behavior-preserving opportunities with regression plans.
- **Developer/Agent Workflow Standard:** concise repeatable operating procedure and context-loading rules.
- **Automation Backlog:** only automations that reduce measured manual effort or operational risk.
- **Reliability & Security Evidence:** reproducible checks for critical lifecycle, authorization, cancellation and data-safety paths.
- **Readiness Decision:** explicit pass/fail for the exit criteria below, including remaining accepted limitations.

Prefer updating the existing Project Guide, Roadmap, architecture documents, UX/UI Audit and development workflow guide. This plan is the single detailed plan for this phase; do not create parallel reports for the same findings.

## 7. Exit criteria — required before resuming F-10

The phase is ready to close only when all applicable criteria below are evidenced:

1. **Workspace visibility:** all in-scope repositories and active workstreams have an owner, current status, authoritative documentation entry point and known dependency relationships. Unknowns and protected exclusions are explicit.
2. **No critical blockers:** no unresolved P0 or P1 finding remains in the reviewed scope. Any exception requires an explicit user decision with documented impact and mitigation.
3. **Ownership correctness:** critical service, process, credential, data and Worker lifecycle operations have an unambiguous owner and documented authority boundary. Unknown ownership fails closed.
4. **Critical workflow coverage:** each identified critical end-to-end workflow has a repeatable verification procedure and recorded result. Core acceptance scenarios pass on three consecutive local runs where repeatability is applicable; flaky or non-deterministic checks are tracked rather than hidden.
5. **Failure-path behavior:** critical startup, shutdown, timeout, cancellation, partial-failure and recovery paths have tests or reproducible smoke checks appropriate to their risk. Unknown task/generation ownership must never trigger an unsafe stop or automatic replay.
6. **Security baseline:** secrets are not exposed in ordinary config, logs, prompts or renderer state; high-risk authorization and filesystem/process boundaries have evidence; no unresolved high-severity security finding remains in scope.
7. **Regression safety:** every behavior-changing remediation has focused tests, and every behavior-preserving refactor has relevant regression coverage. No known regression is left unexplained.
8. **Performance baseline:** material performance claims have before/after measurements. No optimization is accepted solely on intuition; no material regression is introduced without an explicit trade-off decision.
9. **Workflow usability:** a developer/agent can follow the documented path from task intake through context selection, implementation, verification and handoff without relying on undocumented tribal knowledge for the reviewed workflows.
10. **Workspace usability:** common operational tasks have clear instructions and state semantics; users can distinguish managed, connected, discovered and external resources, understand failures and identify safe next actions.
11. **Documentation integrity:** the Master Spec, Roadmap, Project Guide and owning specialist documents agree on status and ownership. Planned/proposed capabilities are not presented as implemented.
12. **Backlog disposition:** remaining P2/P3 findings are prioritized and either scheduled, explicitly deferred or accepted with rationale. The next product feature and its entry conditions are unambiguous.

Passing this gate does not mean the whole platform is defect-free or fully cross-platform. It means the reviewed workspace is sufficiently understood, controlled and evidenced to resume planned product development safely.

## 8. Reporting format

For each finding:

| Field | Required content |
| --- | --- |
| ID / priority | Stable ID and P0–P3 |
| Category | Defect, Simplification, Refactoring, Architecture, Performance, Automation, Reliability, Security or Usability |
| Evidence | Repository, path, test, log, workflow or reproducible observation |
| Impact | User, data, security, reliability, delivery or maintenance impact |
| Recommendation | Smallest effective change |
| Risk / dependencies | Compatibility, ownership, migration and cross-project implications |
| Acceptance | Reproducible check and measurable expected result |
| Status | Open, accepted, in progress, verified, deferred or closed |

Avoid audit findings without evidence, recommendations without an owner, and remediation without a verification plan.

## 9. Non-goals

- Rewriting the platform or all repositories.
- Achieving theoretical perfection or claiming zero defects.
- Adding features to make the workspace appear more multifunctional.
- Replacing established specialist tools without a demonstrated need.
- Optimizing unmeasured code paths.
- Reorganizing files or abstractions solely for aesthetic consistency.
- Changing external or user-owned infrastructure outside an explicit approved scope.
- Treating AI-generated review output as proof without source/test/runtime evidence.
