# AI Agent Development Enablement — Task Plan

**Parent capability:** Stage 5 — Developer Workflow
**Status:** Partially implemented. MCPWorkers Tool Router v1 is merged (PR #31), the host caller-admin/data-root contract is merged (PR #32), and dedicated Manager credential resolution is merged in MCPWorkers PR #34. The Aggregator's profile-scoped MCP client and inherited control-pipe endpoint are merged on `main` (PR #3). DevKit Agent Profile schema/store is merged (PR #33), project-scoped CRUD IPC/preload integration is merged (PR #35), and caller provisioning plus the DevKit-to-Aggregator Main Process bridge are merged (PR #36/#37). An isolated cross-repository fixture E2E verifies the authenticated path through the real Tool Router service and Aggregator MCP client. DevKit now packages and supervises the separate Tool Router service through its Runtime/ProcessManager, with Manager dependency gating, process ownership, readiness and named-pipe shutdown; development and packaged sidecar smoke tests pass. The service fails closed for both missing Manager credentials and a locked KeePassXC provider. DSB-11 disposable Manager acceptance also passes: DevKit's dedicated external client has read/health/lifecycle scopes, rejects the Tool Router KeePassXC reference, observes scope denial and revocation, and revocation does not mutate the fixture Worker. A supported headless KeePassXC unlock handoff remains open: Manager's KeePassXC provider currently requires an interactive Worker Manager terminal, and the existing DevKit broker is restricted to LocalMCP upstream credentials. Renderer profile UX, lifecycle migration, live authenticated DeepSeek Worker pilot and complete execution handoff also remain open.

**Architecture:** [AI Agent Development Infrastructure](../architecture/AI_AGENT_DEVELOPMENT_INFRASTRUCTURE.md)

**MCP transport boundary:** [MCPWorkers Integration](../architecture/MCPWORKERS_INTEGRATION.md)

**Future stdio transport:** [MCPWorkers MCP Transport Proposal](../architecture/MCPWORKERS_MCP_TRANSPORT_PROPOSAL.md)

**First Skill draft:** [Feature-ADR](../../skills/feature-adr/SKILL.md)

**Decisions:** [ADR-0001](../architecture/decisions/ADR-0001-devkit-agent-control-plane.md); [ADR-0002](../architecture/decisions/ADR-0002-mcpworkers-only-local-mcp-runtime.md); [ADR-0003](../architecture/decisions/ADR-0003-multi-ai-orchestration-and-mcp-tool-routing.md); [ADR-0004](../architecture/decisions/ADR-0004-mcpworkers-tool-router-data-plane.md)

## Delivery boundary

This plan must not expand the in-progress Stage 2 Unified Workspace MVP or bypass the existing Stage 3 and Stage 4 sequence. A small documentation/local pilot may be conducted earlier, but DevKit product acceptance belongs to Stage 5.

The implementation should be delivered as one useful vertical slice at a time. Do not build a generalized marketplace or adapter framework before a real end-to-end project workflow proves the required contracts.

## Backlog

| ID | Priority | Task | Dependencies | Acceptance evidence |
|---|---|---|---|---|
| DAI-00 | P0 | Publish architecture decision, master-source update, templates and this task plan | None | Reviewed docs committed; source replacement instructions provided |
| DAI-01 | P0 | Complete the MCPWorkers Tool Router v1 consumer contract and authenticated Worker pilot; retain a separate stdio design path where required | Stage 2 acceptance; MCPWorkers Tool Router v1 and host caller-admin/data-root contract (PR #31/#32), Manager credential resolution (PR #34) | **Partially implemented:** Aggregator client and inherited control-pipe endpoint are merged; DevKit provisions/revokes unique profile-scoped callers, stores tokens encrypted with OS safeStorage, and issues read-only allowlists. The DevKit → Aggregator → actual MCPWorkers Tool Router → fixture Worker E2E passes: authenticated discovery, authorized call, denied call, durable audit and session cleanup. DevKit now packages the distinct Router service entrypoint and supervises it through a dedicated Runtime/ProcessManager adapter with Manager dependency gating, independent process ownership/health, Router readiness and bounded named-pipe shutdown. Development and packaged sidecar smoke tests pass. PR #34 resolves the Manager token only from the dedicated `tool-router-read` client with exactly `workers.read` through an explicit KeePassXC Secret Provider reference. Still required: a supported headless KeePassXC unlock handoff (the current Manager provider requires an interactive Worker Manager terminal; the LocalMCP-only DevKit broker must not be broadened or reused), then live authenticated DeepSeek Worker E2E for discovery, calls, cancellation, timeout, bounded results and lifecycle. Stdio-backed servers remain on the separate Manager-owned proposal; no LocalMCP dependency |
| DAI-02 | P0 | Define project Agent Profile schema and lifecycle states | DAI-01 contract | **Foundation merged:** DevKit PR #33 adds strict schema v1 and bounded project-scoped persistence. **IPC slice implemented:** project-scoped CRUD handlers and typed preload API (PR #35). **Caller security slice implemented:** Main Process provisioning/revocation, OS-backed encrypted token storage, sanitized summary IPC and Main Process-to-Aggregator control pipe; initial allowlists are read-only. Still required: explicit lifecycle/migration states and profile selection UX |
| DAI-03 | P0 | Implement project context standards: AGENTS.md bootstrap/merge, ADR template, source hierarchy and Change-Scoped Development workflow | DAI-02 | Existing user edits are preserved; generated updates are diffable; a sample project passes the workflow |
| DSB-11 | P0 | Accept DevKit's separate Worker-management external client and scoped Manager API lifecycle | MCPWorkers API v1; DevKit `McpWorkersClient` | **Disposable acceptance passed:** exact `devkit` client scope set (`workers.read`, `workers.health`, `workers.lifecycle`), dedicated KeePassXC reference enforcement, authenticated Definition/Instance read, Worker health/lifecycle, insufficient-scope denial, immediate revocation (401), and proof that revocation does not stop or modify the Worker. The fixture uses a real in-process Manager API and a disposable Worker Instance with a test adapter; no live KeePassXC or production Manager is accessed.
| DAI-04 | P1 | Build the first useful DevKit control-plane vertical slice: browse/review MCP and Skills, assign an Agent Profile, validate prerequisites and show actual runtime state | DAI-01, DAI-02 | One project profile can be reviewed and activated through supported APIs; install/enable/start remain explicit |
| DAI-05 | P1 | Integrate CodeGraph as the first structural code-index MCP | DAI-01, DAI-04 | A representative large project can answer symbol/dependency/impact queries; index freshness and repository ignore boundaries are verified |
| DAI-06 | P1 | Adapt Feature-ADR Pipeline into a single-agent Skill set | DAI-03 | S/M/L workflows work without requiring swarm/fleet/subagents; Skill source, version and permissions are visible |
| DAI-07 | P2 | Add Semgrep as an optional Security Review profile | DAI-04 | Security checks run on an explicit target scope; findings include evidence and are not treated as automatic proof of functional correctness |
| DAI-08 | P3 | Run a Neural Memory pilot and decide adopt/defer/remove | DAI-03, DAI-05 | Precision, stale/conflicting recall, project isolation, export/deletion and measurable time/token impact are recorded |
| DAI-09 | P2 | Add agent/client adapters and configuration export, including remote-client compatibility analysis | DAI-02, DAI-04 | Local agent works independently; each remote client declares actual transport and capability constraints; no insecure endpoint exposure |
| DAI-10 | P1 | Implement Aggregator Plan/Code lifecycle, Final Agent synthesis and post-synthesis Worker handoff | DAI-01, DAI-02 | Plan Mode proves zero Worker/tool calls; Code Mode proves collective analysis and Final Synthesis complete before structured handoff; bounded tool loop, cancellation, timeout and evidence correlation pass |
| DAI-11 | P2 | Add DevKit's unified control/status integration for Multi-AI Aggregator and MCP orchestration | DAI-02, DAI-04, DAI-10 | DevKit configures profiles, modes and permissions; delivers approved Skill context; displays task/runtime state without duplicating provider orchestration or Worker ownership |
| DAI-12 | P1 | Implement dedicated DeepSeek Worker/Bridge and provider-to-Worker association | DAI-01, DAI-02, DAI-10 | MCPWorkers-managed Worker, Desktop session isolation, request correlation, health/capability reporting, bounded cancellation and indeterminate outcomes pass E2E |
| DAI-13 | P1 | Define approved Skill package delivery and runtime-dependent asset provisioning | DAI-02, DAI-04 | DevKit stores reviewed Skill packages; Aggregator receives approved versions; runtime assets use owning runtime; no Worker self-discovery or implicit permissions |

Priorities indicate product sequence, not permission to skip dependencies or current stage gates.

## Detailed work packages

### DAI-01 — Tool Router consumer contract and Worker pilot

- The baseline is accepted: MCPWorkers Public API v1 remains the Worker control plane; Tool Router v1 is a separate loopback MCP data-plane process for already-running, explicitly declared, authenticated Worker HTTP endpoints.
- Tool Router reads Worker metadata through a dedicated Manager external client scoped to `workers.read`; it connects directly to Worker endpoints and does not ask Manager to relay MCP messages.
- The trusted Main Process-to-Aggregator bridge is implemented: DevKit resolves the profile caller token in Main Process and sends it through an inherited duplex pipe; Renderer receives only project/profile IDs and sanitized tool metadata.
- An isolated cross-repository fixture E2E uses the actual MCPWorkers Tool Router service and Aggregator MCP client. It verifies authenticated discovery, authorized call, denied call without Worker dispatch, durable audit, sanitized results and session cleanup. Run after building the DevKit, MCPWorkers Tool Router and Aggregator TypeScript outputs: set MCPWORKERS_REPO and AGGREGATOR_REPO, then execute `npm run test:agent-tool-router-e2e` from DevKit.
- MCPWorkers PR #34 resolves the Tool Router Manager token from the dedicated `tool-router-read` client with exactly `workers.read`, through an explicit KeePassXC Secret Provider reference. The Router fails closed before binding when the client/reference is missing or KeePassXC is locked in a non-interactive service process. A packaged Router has no interactive Worker Manager terminal; a dedicated headless unlock handoff is still required. Do not reuse or broaden DevKit's existing LocalMCP-only credential broker for this Manager credential.
- Still required: a live authenticated DeepSeek Worker pilot and production E2E for cancellation, timeouts, bounded results and lifecycle. Tool Router v1 does not launch or manage Worker processes and does not support generic stdio-server provisioning. If CodeGraph requires stdio execution, continue the separate Manager-owned stdio transport proposal; do not launch it directly from DevKit.

- DevKit remains the user-facing Control Plane and must not read private Manager files, bypass adapters, or modify existing LocalMCP / LocalMCP-Tunnel user workflows.

### DSB-11 — DevKit external-client and Worker-management acceptance

- The DevKit Worker-management client is a distinct Manager external client ID `devkit` with exactly `workers.read`, `workers.health` and `workers.lifecycle`. It must not reuse `tool-router-read`, `devkit-credentials` or `devkit-package-provisioning`.
- DevKit Main Process pins the main connection to `Dev Secrets / MCPWorkers / DevKit`; credential and package clients use their own exact entry paths and independent connection stores. A wrong or persisted mismatched reference is rejected before secret resolution.
- Run `npm run test:mcpworkers-devkit-client` after building DevKit TypeScript and the sibling MCPWorkers Worker Manager dist. The test starts the actual Manager API against a disposable data root and registers a fixture Definition/Instance and adapter.
- Acceptance verifies authenticated reads, health and lifecycle; read-only scope denial for health/lifecycle; DevKit's denial of `workers.credentials`; immediate 401 after revocation for read/health/lifecycle/credential access; and unchanged Worker state/adapter calls after revocation. The independent Tool Router read-only client remains valid.
- The test uses an in-memory Secret Provider and test-only reference encryption. It does not access a live KeePassXC database, Manager data root or Worker process. It verifies no raw client/root token in DevKit connection settings, Manager client storage, connection status or snapshot data.
- The API's unauthenticated `/v1/health` endpoint is liveness only; it is not evidence that a scoped client is authenticated. The DevKit connection status performs an authenticated Definition read.

### DAI-02 — Agent Profile contract

Define a minimal versioned manifest. At minimum it should describe:

- schema version and project identity;
- profile ID and selected agent/client targets;
- MCP server IDs, version constraints, required/optional state and capabilities;
- Skill IDs, version constraints and activation state;
- permissions and trust/approval metadata;
- logical secret references only;
- configuration source/owner and runtime adapter;
- export compatibility and unsupported capability reporting.

Do not put runtime process IDs, resolved tokens, passwords, host-specific absolute paths, or private credentials in a committed project profile.

### DAI-03 — Project context standard

- Provide and document AGENTS.md and ADR templates.
- Keep root instructions concise and project-specific.
- Link to focused architecture and feature documents rather than embedding the full architecture into every prompt.
- Define S/M/L routing and single-agent Change-Scoped Development.
- Preserve user-edited instruction files. Updates must provide a diff/merge or additive patch; no blind overwrite.
- Record durable architecture decisions and update docs only when durable knowledge changes.

### DAI-04 — Control-plane vertical slice

Deliver an end-to-end workflow for one project:

1. Find a supported MCP/Skill in an official or publisher-controlled source.
2. Inspect provenance, version, compatibility, permissions and requirements.
3. Save a configuration without executing it.
4. Assign it to an Agent Profile.
5. Validate runtime and client compatibility.
6. Obtain explicit approval before installation/activation or new permissions.
7. Connect through the MCPWorkers-owned MCP transport; do not launch an unmanaged local MCP process as a fallback.
8. Display actual health and tools, with sanitized diagnostics.
9. Disable or remove without deleting unrelated worker/runtime data.

### DAI-05 — CodeGraph pilot

- Select one representative large project with enough modules/dependencies to measure retrieval improvement.
- Configure a project-local index and respect ignore/exclusion rules.
- Expose CodeGraph to the project profile only through the verified MCPWorkers-owned transport. Its upstream `codegraph install` command must not be used because it writes directly to external agent configurations.
- Measure time/tool calls spent locating relevant symbols, dependencies and call paths before/after.
- Validate graph freshness after source changes.
- Do not add Serena in parallel unless a demonstrated gap remains.

### DAI-06 — Feature-ADR Skill adaptation

- Use the open Agent Skills directory format and validate the required `SKILL.md` frontmatter and directory naming.
- Maintain the DevKit-native source at `skills/feature-adr/SKILL.md`; a repository-local draft now exists but is not installed or active in any client.
- Review upstream package contents and supported host behavior as reference only. Do not run its installer or copy host-specific hooks, agents, commands, or runtime dependencies.
- Adapt the useful requirements, research, ADR, planning, implementation and verification workflow in original DevKit wording.
- Use S/M/L routing; no XL tier, subagents, swarm, fleet, or parallel-worker requirement.
- Keep quick, well-understood fixes on the small path.
- Add a Skill Library/client-adapter implementation only after the format, provenance, permission and non-destructive materialization contract is agreed.

### DAI-07 — Semgrep profile

- Select local CLI or MCP integration based on supported, maintained interfaces and deployment constraints.
- Make the profile opt-in or risk-triggered.
- Run relevant rules against changed files or affected modules where supported.
- Triage findings against real call paths; do not treat every rule hit as a confirmed defect.
- Keep unit/integration tests, type checks, lint, build and runtime checks as separate quality evidence.

### DAI-08 — Neural Memory evaluation

Do not install it as a base dependency. Compare it against the baseline consisting of repository source, AGENTS.md, architecture docs, ADRs, task docs, and CodeGraph.

Evaluate:
- retrieval precision and relevance;
- stale, contradictory, or cross-project recall;
- project scoping and data isolation;
- deletion, export, backup and recovery;
- latency and context/token overhead;
- measurable reduction in repeated exploration or implementation time.

Adopt only if it provides a measurable benefit and can be clearly subordinated to current repository evidence.

### DAI-09 — Agent/client adapters

- Start with the local agent/runtime path through MCPWorkers only; do not add LocalMCP or another parallel local MCP runtime.
- Define adapter contracts independently of UI components.
- Keep secrets and local-only endpoints out of exported configuration.
- Treat GPT.com/ChatGPT Web as an optional remote client requiring a supported secure transport; do not make it the primary runtime.
- Test each client separately and report unsupported features explicitly.

## Definition of done

The Stage 5 capability is complete only when one real project can be onboarded, assigned an Agent Profile, given the correct project instructions and Skills, connected to the required MCP tools through a verified runtime, and developed through the single-agent Change-Scoped workflow with reproducible validation and traceable Git changes.

The completion report must distinguish implemented, tested, and unverified behavior. It must state which MCP/Skills were actually enabled, which checks ran, which limitations remain, and how to roll back the configuration.


### DAI-12 — DeepSeek Worker/Bridge

- Implement DeepSeek as both an Aggregator model provider and a separately managed MCPWorkers Worker.
- Keep the Bridge as an isolated Worker package/process with explicit Definition, Instance, health and capability contracts.
- Use the authenticated user Desktop session; do not bypass authentication or extract protected credentials.
- Enforce session isolation, request correlation and bounded cancellation.
- A timeout must not trigger Stop/cancel unless the Bridge can prove ownership of the active generation. If correlation/ownership is lost, report indeterminate and do not interfere with another generation.
- Do not modify existing LocalMCP or LocalMCP-Tunnel configuration or runtime.

### DAI-13 — Skill delivery and runtime assets

- DevKit remains the source/catalogue owner for Skill metadata, provenance, version, review and project assignment.
- Define a versioned Skill Delivery contract from DevKit to Aggregator/Final Agent for approved instruction Skills.
- Skills do not grant MCP, filesystem, shell, network or secret permissions.
- Runtime-dependent assets are provisioned by their owning runtime; use MCPWorkers only where assets belong to a supported Worker/runtime package.
- A Worker cannot browse catalogues, download arbitrary Skills or authorize dependencies itself.
