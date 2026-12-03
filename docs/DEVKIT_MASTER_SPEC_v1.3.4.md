# DevKit — Master Product & Architecture Specification
**Canonical project brief:** v1.3.4
**Last structural review:** 2026-12-03
**Status:** Active
**Repository:** https://github.com/Ten-Dark/DevKit

> This document is the compact entry point and cross-domain contract for the DevKit project. It defines the product identity, non-negotiable architecture boundaries, current accepted baseline and source-of-truth hierarchy. Detailed domain behavior belongs to the linked specialist documents; do not duplicate it here.

## 1. How to use this document

Use this document to understand DevKit as a whole and to identify the authoritative document for a specific question.

### Source-of-truth hierarchy

| Domain | Authoritative source |
| --- | --- |
| Agent/developer entry point, repository navigation and concise implementation status | [Project Guide](PROJECT_GUIDE.md) |
| Product purpose, goals, non-goals and UX direction | [Product Vision](PRODUCT_VISION.md) |
| UX/UI audit scope, current page inventory and redesign backlog | [UX/UI Audit & Redesign](UX_UI_AUDIT.md) |
| Focused developer utility requirements and acceptance | [Feature specifications](features/) |
| Current stage sequence, priorities and delivery status | [Roadmap](ROADMAP.md) |
| Workspace-wide engineering health, optimization scope and readiness gate | [Workspace Engineering & Optimization Plan](plans/WORKSPACE_ENGINEERING_OPTIMIZATION.md) |
| Logical architecture, ownership, runtime and platform boundaries | [Architecture Blueprint](architecture/ARCHITECTURE_BLUEPRINT.md) |
| Accepted baseline architecture decisions | [Architecture Decision Register](architecture/ARCHITECTURE_DECISIONS.md) |
| Formal AI-agent/control-plane decisions | [ADR-0001](architecture/decisions/ADR-0001-devkit-agent-control-plane.md), [ADR-0002](architecture/decisions/ADR-0002-mcpworkers-only-local-mcp-runtime.md), [ADR-0003](architecture/decisions/ADR-0003-multi-ai-orchestration-and-mcp-tool-routing.md), [ADR-0004](architecture/decisions/ADR-0004-mcpworkers-tool-router-data-plane.md), [ADR-0005](architecture/decisions/ADR-0005-devkit-tool-router-runtime.md) |
| Service health, dependencies and orchestration | [Service Intelligence](architecture/SERVICE_INTELLIGENCE.md) |
| MCP and Skills catalogue design | [MCP & Skills Libraries](architecture/MCP_AND_SKILLS_LIBRARIES.md) |
| AI Agent Development Infrastructure | [Architecture](architecture/AI_AGENT_DEVELOPMENT_INFRASTRUCTURE.md) and [implementation plan](plans/AI_AGENT_DEVELOPMENT_ENABLEMENT.md) |
| Inspector architecture | [Inspector](architecture/INSPECTOR.md) |
| MCPWorkers Manager, Worker lifecycle and separate Tool Router data-plane boundary | [MCPWorkers Integration](architecture/MCPWORKERS_INTEGRATION.md), [ADR-0004](architecture/decisions/ADR-0004-mcpworkers-tool-router-data-plane.md), [ADR-0005](architecture/decisions/ADR-0005-devkit-tool-router-runtime.md) |
| MCP connection, credential and Storage behavior | [MCP & Integrations Guide](guides/mcp-integrations.md) |
| Stage acceptance and validation evidence | The corresponding [Stage 0](architecture/STAGE_0_FOUNDATION.md), [Stage 1](architecture/STAGE_1_RUNTIME.md) or [Stage 2](architecture/STAGE_2_UNIFIED_WORKSPACE.md) record |
| Development, agent workflow and release procedures | [Development guide](guides/development.md), [MVP-first workflow](guides/development-workflow.md), [Release guide](guides/releasing.md) |
| Security findings and open release gates | [Security Review](guides/SECURITY_REVIEW.md) and [Windows Code Signing](guides/WINDOWS_CODE_SIGNING.md) |

When sources disagree:
1. Current implementation and automated tests establish what actually exists.
2. Accepted architecture decisions establish intended contracts.
3. Stage records establish what was implemented and accepted at a given point.
4. Product Vision and Roadmap establish product direction and delivery order.
5. Proposals and plans are not implementation claims.
6. Archived documents are historical and must not be used as current instructions.

### Status vocabulary

- **Implemented:** present in the repository.
- **Verified:** supported by an identified test or live acceptance check.
- **Accepted:** required acceptance criteria have passed for the stated platform/scope.
- **Planned:** approved direction, not yet implemented.
- **Proposed:** under consideration; not an accepted contract.
- **Deferred:** intentionally excluded from the current stage.
- **External:** owned and operated outside DevKit.

A specification is not evidence that a feature exists. State platform and scope whenever describing acceptance.

## 2. Executive summary

DevKit is an independent, modular, portable and cross-platform **Developer Workspace Platform**. It provides a coherent control surface for a developer's projects, services, MCP integrations, data sources, credentials, workflows and quality controls.

DevKit is not a monolithic IDE, a replacement for every connected product, or a new runtime for every tool. It coordinates specialist applications through explicit contracts while preserving their ownership.

The product principle is:

> One workspace. All development infrastructure.

## 3. Product contract

The complete product definition is maintained in [Product Vision](PRODUCT_VISION.md). The following boundaries are architectural constraints.

### Goals

- One coherent workspace for projects, services, MCP, storage, workflows and quality.
- Explicit visibility into ownership, health, readiness, dependencies and lifecycle state.
- Safe orchestration of DevKit-managed components.
- Integration with existing specialist products instead of reimplementing them.
- Protected handling of credentials and non-secret configuration intent.
- Portable workspace data, backup, migration, update and removal paths.
- Provider-independent developer and AI-agent workflows.

### Non-goals

- Replacing Karakeep, Obsidian, GitHub, editors, CI providers or specialist MCP products.
- Automatically managing arbitrary processes or resources DevKit cannot prove it owns.
- Executing discovered third-party MCP servers or Skills merely because they were browsed or saved.
- Treating AI output as proof of correctness or security.
- Building a full enterprise project-management platform before the core workspace is useful.

### Product principles

- **Managed, not invasive:** DevKit manages only explicitly registered or provisioned resources.
- **Modular by contract:** domain logic is separated from provider and platform adapters.
- **Observable:** process existence, service health and readiness are distinct states.
- **Safe by default:** least privilege, explicit trust, secret isolation, bounded operations and reversible changes.
- **MVP-first:** deliver complete vertical slices and avoid speculative infrastructure.
- **Engineering readiness before expansion:** after the current workspace baseline, pause new feature work for an evidence-based review of architecture, reliability, security, performance, workflow and usability; resume the existing feature roadmap only after its documented readiness gate passes.
- **User-centered UX:** make product relationships, ownership, state and action consequences understandable; use progressive disclosure for technical details.
- **Simplify use, not capability:** reduce setup steps, repeated manual work and cognitive load through automation, sensible defaults, guided flows and progressive disclosure. Do not remove supported functionality, security controls, observability, reliability, accessibility or measured performance to make the interface appear simpler. Keep advanced capabilities available behind clear controls while preserving permission and ownership boundaries.
- **Accessible and responsive by default:** support keyboard navigation, visible focus, meaningful labels, readable contrast and non-blocking operations.

## 4. Platform architecture and ownership

The full architecture is defined in [Architecture Blueprint](architecture/ARCHITECTURE_BLUEPRINT.md).

| Plane | Owner | Responsibility |
| --- | --- | --- |
| Control Plane | **DevKit** | Workspace UI, project context, MCP/Skills catalogues, Agent Profiles, adapter configuration intent, trust/approval state and sanitized status |
| Runtime Plane | **MCPWorkers** and other explicitly integrated runtimes | Worker Definitions/Instances, package installations, runtime configuration and execution lifecycle under their public contracts |
| Consumer Plane | **AI agents, IDEs and supported clients** | Consume project instructions, approved Skills and MCP capabilities through supported adapters |

DevKit is the user-facing control plane. It must not bypass a connected runtime's supported API by editing private registries, configuration files or process state.

### Resource ownership modes

- **Managed:** DevKit provisioned the resource and has a verifiable ownership record. Lifecycle operations are allowed only when the adapter declares the capability.
- **Connected:** an existing external resource. DevKit may observe or operate only through explicitly granted adapter capabilities; it is not eligible for automatic deletion or migration.
- **Discovered:** metadata found in a catalogue or on the host. Discovery does not grant trust, installation or lifecycle authority.
- **Unmanaged:** outside DevKit's authority. Do not claim control over it.

### Lifecycle rules

- A process being alive does not prove that its service is healthy or ready.
- Start/stop/restart/update/delete controls must reflect verified ownership and adapter capabilities.
- DevKit may stop only a Manager process it launched and still owns.
- Attaching to an already-running external Manager is non-owning; DevKit must not stop it.
- Starting MCPWorkers Manager must not automatically start Worker Instances.
- Unknown ownership or stale process identity must fail closed; never terminate a process based only on a persisted PID.

## 5. Key integration contracts

These are cross-project invariants. Specialist guides own the detailed procedures and schemas.

### MCPWorkers

- MCPWorkers is the sole management path for LocalMCP and LocalMCP Tunnel Worker Instances.
- DevKit uses the authenticated, versioned MCPWorkers Public API v1 for Definition/Instance discovery, health and explicit Worker lifecycle requests.
- DevKit Runtime may attach to an external Manager or launch a configured Manager sidecar. It shuts down only a Manager launched by the current DevKit session.
- Manager startup does not start Worker Instances.
- DevKit does not read or mutate MCPWorkers Registry files, worker configuration files, package directories or worker processes directly.
- The standalone external LocalMCP Tunnel HTTP runtime remains independently managed; it must not be stopped, restarted or reconfigured by DevKit.
- MCPWorkers Public API v1 remains the Worker control API, not an MCP tool-transport endpoint. Tool Router v1 is accepted as a separate loopback data-plane process for already-running, explicitly declared, authenticated Worker HTTP endpoints; it is not part of Manager API v1 and does not own Worker lifecycle. A real Worker pilot and external consumer integration remain pending.

### MCP and Skills

- MCP servers and agent Skills are separate capability types with separate trust, installation and activation semantics.
- Browsing a catalogue is read-only. Saving a definition does not execute or activate third-party content.
- Generic direct MCP connections and MCPWorkers-managed Worker Instances are distinct integration paths with distinct ownership.
- Credentials are resolved in the privileged main process through approved secret-provider references; raw secrets must not reach renderer state, project files, prompts or logs.
- The current MCP client supports local stdio and remote Streamable HTTP under explicit connection/trust confirmation. This describes the existing Stage 2 capability, not a general MCPWorkers transport.
- ADR-0002 governs the target architecture for new local MCP integrations. Tool Router v1 is the accepted separate data plane for authenticated loopback HTTP Worker endpoints; the future Manager-owned stdio transport remains a separate proposal for stdio-backed servers such as CodeGraph. Neither decision silently authorizes removal of existing Stage 2 stdio support or migration of current user tooling.

### Connected applications and data

- **Karakeep:** connection/authentication status only. DevKit must not read, search, index, download, create, edit, archive, delete or synchronize bookmarks or attachments.
- **Obsidian:** read-only local vault browsing and Markdown preview; no mutation of notes or settings.
- **Multi-AI Aggregator:** Aggregator retains ownership of model orchestration, browser-provider sessions, its window and shutdown lifecycle. DevKit launches it with a dedicated inherited control pipe for profile-scoped Tool Router connection requests; DevKit does not duplicate model orchestration or browser-provider implementation. The Tool Router service remains a separately operated MCPWorkers component. See [AI Agent Development Infrastructure](architecture/AI_AGENT_DEVELOPMENT_INFRASTRUCTURE.md) and [ADR-0003](architecture/decisions/ADR-0003-multi-ai-orchestration-and-mcp-tool-routing.md).
- **Chat2Agent:** retired from the active DevKit integration surface. See the [retirement record](architecture/CHAT2AGENT_RETIREMENT.md).
- Other user projects and services remain independent unless a specific integration contract explicitly adopts them.

## 6. Main workspace areas

Product behavior and UX goals are defined in [Product Vision](PRODUCT_VISION.md). Detailed technical contracts are linked below.

| Workspace area | Responsibility | Detailed source |
| --- | --- | --- |
| Overview | Workspace health, events and active work | Product Vision |
| Projects & Workflow | Repositories, project context, tasks and workflow orchestration | AI Agent Development Infrastructure |
| Services | Registered services, health, dependencies and lifecycle | Service Intelligence |
| MCP Library | MCP discovery, saved connections, tools metadata and trust | MCP & Skills Libraries; MCP & Integrations Guide |
| Skills Library | Skill discovery, provenance, dependencies and activation boundaries | MCP & Skills Libraries |
| Storage | Connected folders, Obsidian and approved external stores | MCP & Integrations Guide |
| Vault / Secrets | Secret references, providers and protected resolution | Architecture Blueprint; MCP & Integrations Guide |
| Inspector | Infrastructure observation and project quality analysis | Inspector |
| Toolbox | Focused developer utilities | Feature specifications |
| Settings | Workspace, runtime, services, integrations and security | Product Vision |

### Inspector and developer utilities

Inspector is an independent observation and quality subsystem. Deterministic checks and reproducible evidence are authoritative; AI-assisted analysis must be labeled as advisory and must not silently become proof.

- **F-09:** Color Converter & Palette — MVP merged into main on 2026-12-01; merge commit b6fb706224f228b62f4f659d33f1bae05f7a6683.
- **F-10:** Port Inspector.
- **F-11:** Project Inspector.

F-11 is a focused project-analysis vertical slice within Inspector, not a competing analysis engine. Requirements and acceptance criteria live in the features directory.

### Stage 3 — Developer Utilities status

F-09 Color Converter & Palette is implemented as the first Stage 3 vertical slice. Its local acceptance evidence and exact supported syntax are maintained in [F-09 feature specification](features/F-09-color-converter.md). F-10 Port Inspector is next; F-11 Project Inspector follows it. Stage 3 product feature delivery is paused until the [Workspace Engineering & Optimization readiness phase](plans/WORKSPACE_ENGINEERING_OPTIMIZATION.md) passes its exit criteria.

## 7. AI Agent Development Infrastructure

The accepted target architecture separates DevKit as the user-facing Control Plane, Multi-AI Aggregator as the collective intelligence/orchestration owner, and MCPWorkers as the Worker provisioning/runtime owner. MCPWorkers Tool Router v1 is implemented as a separate data-plane process for authenticated loopback HTTP Worker endpoints. The Aggregator's profile-scoped MCP client and DevKit control-pipe bridge are implemented. An isolated cross-repository fixture E2E verifies the control-pipe → Aggregator MCP client → authenticated Tool Router → fixture Worker path, including discovery, authorized/denied calls, audit and session cleanup. MCPWorkers PR #34 resolves the Manager read token only from the active dedicated `tool-router-read` client with exactly `workers.read`, through the Worker Manager Secret Provider and an explicit KeePassXC reference. DevKit now packages and supervises the separate Router service, but a headless KeePassXC unlock handoff remains open: the current Manager provider requires an interactive Worker Manager terminal, while the packaged Router is headless. Development and packaged smoke tests confirm the service fails closed before binding when the Manager client is missing or KeePassXC is locked. The existing LocalMCP-only DevKit broker is not reused or broadened. A real authenticated Tool Router listener, live DeepSeek Worker pilot and complete execution handoff remain pending. The complete Plan/Code workflow is not an implemented end-to-end capability or part of Stage 2 acceptance.

Every task explicitly selects one of two modes:
- **Plan Mode:** configured models collectively analyze the request; a Final Agent synthesizes one coherent answer/plan and returns it to the user. No Worker handoff or tool execution occurs.
- **Code Mode:** the same collective analysis and synthesis happens first. Only after synthesis does the Final Agent create a structured execution brief and hand it to the corresponding approved Worker. The Worker executes through assigned MCP capabilities and approved Skills; evidence returns to Aggregator for verification and the final report.

The Final Agent is a logical orchestration role, not necessarily a fourth model. Participating models do not independently execute project changes during collective analysis.

Core rules:
- DevKit owns projects, profiles, mode/policy intent, MCP/Skills catalogues, approvals and monitoring; it does not own provider orchestration or Worker execution.
- Multi-AI Aggregator is the sole AI orchestrator and owner of model sessions, collective analysis, cross-review, synthesis, Final Agent and Plan/Code lifecycle.
- Enforce **Collective Intelligence → Final Synthesis → (Code Mode only) Worker Handoff → Verification**. No participating model may call a Worker before synthesis.
- Plan Mode is non-executing: no Worker handoff, MCP tool invocation or project mutation.
- Code Mode is not unrestricted execution. The Final Agent hands off a structured execution brief only after synthesis; the selected Worker receives only capabilities and Skills assigned by the project Agent Profile and task policy.
- Route execution to the Worker associated with the selected execution agent/provider and approved profile. If no compatible Worker or transport exists, fail closed; do not silently substitute another Worker.
- Tool Router v1 enforces caller identity and per-caller tool allowlists but does not carry project/profile identity. DevKit provisions and revokes unique profile-scoped callers through the supported caller-admin CLI and stores issued tokens encrypted with OS-backed safeStorage; the initial caller allowlist is read-only. DevKit launches Aggregator with an inherited duplex control pipe; only DevKit Main Process resolves caller tokens and sends them to Aggregator Main Process, which owns profile-scoped MCP sessions. Renderer receives only profile IDs and sanitized tool metadata. DevKit now packages the distinct Tool Router service entrypoint and supervises it through a dedicated Runtime adapter/ProcessManager service; Manager and Router retain independent process ownership, health and readiness. Startup is Manager-dependent and explicit through the Code Mode connection path; Aggregator is connected only after Router readiness. Shutdown order is Aggregator MCP sessions, DevKit-owned Router, then DevKit-owned Manager. A bounded session-scoped Windows named-pipe handshake controls Router shutdown. Development and packaged sidecar smoke tests pass, including fail-closed behavior for missing Manager credentials and a locked KeePassXC provider. The Manager read token is never passed through DevKit: Router resolves it through the Manager Secret Provider and performs its authenticated catalogue check before binding. The Manager KeePassXC provider currently requires an interactive Worker Manager terminal, while the packaged Router is headless. A supported headless KeePassXC unlock handoff remains open; the existing DevKit broker is restricted to LocalMCP upstream credentials and must not be broadened or used to proxy the Manager token. Therefore a real authenticated Router listener and live Worker pilot remain pending.
- Worker results and verification evidence return to Aggregator for bounded review and one final report.
- DevKit owns MCP/Skills catalogues, provenance, review state, project assignment and permission intent. MCPWorkers owns supported MCP Worker package acquisition/installation and Worker runtime lifecycle through its own contracts. DevKit must not download packages into or mutate MCPWorkers private directories.
- MCPWorkers package provisioning requires a separately versioned/authorized contract. Public API v1 remains a Worker control API and does not provide generic package installation or MCP tool transport; Tool Router v1 is a separate process and contract, not an API v1 route.
- Skills remain separate from MCP servers. DevKit owns the Skills Library and retrieves/stores reviewed Skill packages after explicit approval. Aggregator receives approved instruction Skills in Final Agent context; runtime-dependent assets may be provisioned only through an explicit contract with their owning runtime. A Worker must not self-discover or fetch arbitrary Skills.
- Agent Profile schema v1, bounded app-local persistence and project-scoped CRUD IPC/preload handlers are implemented in DevKit (PR #33 and PR #35). Caller provisioning/revocation, OS-backed encrypted token storage and the Main Process-to-Aggregator control-pipe bridge are implemented. The isolated fixture E2E passes. Renderer profile UX, explicit lifecycle/migration management and a live authenticated Worker pilot remain open.
- Preserve existing LocalMCP and LocalMCP-Tunnel installations and user-linked configurations.
- Model agreement is not proof of correctness; deterministic checks and execution evidence remain authoritative.

Detailed lifecycle, mode gates, ownership and acceptance criteria: [AI Agent Development Infrastructure](architecture/AI_AGENT_DEVELOPMENT_INFRASTRUCTURE.md). Formal decisions: [ADR-0003](architecture/decisions/ADR-0003-multi-ai-orchestration-and-mcp-tool-routing.md) and [ADR-0005](architecture/decisions/ADR-0005-devkit-tool-router-runtime.md). Work packages: [AI Agent Development Enablement plan](plans/AI_AGENT_DEVELOPMENT_ENABLEMENT.md).

## 8. Security, privacy and trust

- The renderer is unprivileged; privileged operations remain in the main process or narrowly scoped platform adapters.
- IPC inputs, filesystem paths, process launch parameters and external URLs require validation at the privileged boundary.
- Third-party MCP servers and Skills are untrusted until reviewed and explicitly approved.
- Secret values are not stored in ordinary configuration, Git, project context, prompts or logs.
- Remote endpoints transmit protocol data to their operators; users must be able to identify the provider and trust boundary.
- Filesystem access is scoped, bounded and rejects symlink/junction traversal where required by the provider contract.
- Destructive or high-impact operations require explicit authorization and must be limited to resources DevKit can prove it owns.
- Security findings, mitigations and open release gates are maintained in [Security Review](guides/SECURITY_REVIEW.md). Windows signing and publisher-verification procedure is in [Windows Code Signing](guides/WINDOWS_CODE_SIGNING.md).

## 9. Portability, workspace data and lifecycle

DevKit separates application binaries from workspace data and DevKit-managed service resources. A canonical workspace root, ownership metadata, versioned configuration, service data, logs, events, caches and backups must be governed by explicit contracts.

Portability does not mean zero operating-system traces or the ability to remove user-managed external applications. The product must distinguish:
- uninstalling the DevKit application;
- removing DevKit-managed resources with verified ownership;
- disconnecting external resources without modifying them;
- optional complete purge of DevKit-owned workspace data after explicit confirmation.

Backup, restore, migration, update and rollback must preserve user data and provide validation before destructive replacement. Detailed path layout, ownership manifest and removal contracts belong in the [Architecture Blueprint](architecture/ARCHITECTURE_BLUEPRINT.md).

## 10. Current accepted implementation baseline

This section is a concise status snapshot, not a replacement for stage evidence. The [Roadmap](ROADMAP.md) is the source of truth for delivery order and status; stage records own detailed test evidence.

### Stage 0 — Architecture Foundation

Accepted. Baseline product direction, ownership model, architecture boundaries and Stage 1 acceptance criteria were established. See the [Stage 0 record](architecture/STAGE_0_FOUNDATION.md).

### Stage 1 — DevKit Runtime

MVP accepted on Windows 11 x64 and integrated into main. Remaining cross-platform and broader production-readiness work is explicitly separate from the accepted Windows baseline. See the [Stage 1 record](architecture/STAGE_1_RUNTIME.md).

### Stage 2 — Unified Workspace

Implementation and technical acceptance are complete on Windows 11 x64. Stage 2 was integrated into `main` on 2026-11-28 through PR #14 (commit `40ac0b402e947e0acf25a354bef6d1de7846a520`).

Verified acceptance snapshot (2026-11-28):
- 549/549 tests across 54 files; TypeScript and ESLint clean.
- Development Electron E2E: 4/4.
- Packaged Electron E2E: 6/6.
- NSIS-installed Runtime E2E: 1/1.
- Development and packaged MCPWorkers sidecar lifecycle smoke tests passed against isolated data roots.
- Authenticated MCPWorkers API v1, scoped KeePassXC token resolution, Definition/Instance discovery, owned Manager lifecycle and external Manager attach passed.
- Build, NSIS packaging and ASAR validation (7,109 files) passed.
- npm audit at moderate severity: 0 vulnerabilities.
- No P0/P1 defects were found in the reviewed Stage 2 scope.

Known non-blocking limits include Windows 11 x64-only acceptance, unsigned local NSIS build (no signing certificate), no formal WCAG conformance audit, and broader Vault/agent/team workflows outside Stage 2.

The full acceptance record is [Stage 2 — Unified Workspace MVP](architecture/STAGE_2_UNIFIED_WORKSPACE.md). Stage 2 is integrated into `main`; the acceptance snapshot above remains scoped to Windows 11 x64.

### Stage 3 — Developer Utilities (paused pending workspace readiness gate)

F-09 Color Converter & Palette was implemented, locally verified and merged into main on 2026-12-01 (merge commit b6fb706224f228b62f4f659d33f1bae05f7a6683). Stage 3 remains incomplete: F-10 Port Inspector and F-11 Project Inspector remain planned. Product feature delivery is paused by the approved Engineering & Workspace Optimization phase; F-10 remains next after its readiness gate passes. See [F-09 acceptance details](features/F-09-color-converter.md), [Roadmap](ROADMAP.md) and the [optimization plan](plans/WORKSPACE_ENGINEERING_OPTIMIZATION.md).

## 11. Delivery and development policy

The current delivery sequence includes a mandatory Engineering & Workspace Optimization readiness phase before resuming the next planned product feature. Its scope, execution order, protected boundaries, deliverables and exit criteria are defined in the [Workspace Engineering & Optimization Plan](plans/WORKSPACE_ENGINEERING_OPTIMIZATION.md). This is a temporary delivery gate, not a replacement product roadmap or permission for an unbounded rewrite.

- Follow the [Roadmap](ROADMAP.md); do not create a competing roadmap in this document.
- Follow the [MVP-first development workflow](guides/development-workflow.md): plan a bounded stage, deliver a working vertical slice, complete meaningful integration, run stage-level acceptance, then polish by priority.
- Run focused tests during implementation. Run comprehensive stage audits at meaningful acceptance boundaries, not after every small task.
- Address critical security, data-loss, contract-breaking and integration-blocking defects immediately.
- Keep proposals distinct from accepted contracts and implementation status.
- Use Conventional Commits. Stage only task-related changes; preserve unrelated user changes.
- Agents may commit and push scoped completed work and open, update or close pull requests without additional confirmation when relevant validation passes.
- Do not initiate GitHub Actions for routine development validation. Run focused and stage-level checks locally; use `[skip ci]` on commits when supported by the relevant workflow trigger, and verify that no run was created. Never manually dispatch or repeatedly retry a paid/quota-blocked workflow without explicit user authorization.
- Do not merge pull requests, force-push, delete user data or perform destructive cleanup unless explicitly authorized.
- Do not claim a capability is implemented because it appears in a roadmap or proposal.

Operational commands and environment setup: [Development Guide](guides/development.md). Release validation and publication controls: [Release Guide](guides/releasing.md).

## 12. Terminology

- **Control Plane:** DevKit's user-facing configuration, discovery, approval and coordination layer.
- **Runtime Plane:** the system that owns actual Worker installation, configuration and execution lifecycle.
- **Consumer Plane:** AI agents, IDEs and other clients that consume approved capabilities.
- **Managed resource:** a resource explicitly provisioned and owned by DevKit.
- **Connected resource:** a pre-existing or externally owned resource accessed through declared capabilities.
- **Discovered resource:** metadata found by discovery; not yet trusted or activated.
- **Health:** observed operational condition of a service.
- **Readiness:** whether a service can perform the operations required by its dependents.
- **Orchestration:** policy-governed coordination of dependency checks, startup, shutdown and recovery.
- **Agent Profile:** project-scoped, non-secret declaration of the agent capabilities and client configuration required for a project.
- **Inspector finding:** a result backed by reproducible checks, source locations, logs or explicitly labeled AI analysis.

## 13. Canonical documentation map

The maintained documentation index is [docs/README.md](README.md). Historical specifications are in [archive/](archive/); they are not current instructions.

Keep the documentation system small:
- one Product Vision;
- one Roadmap;
- one compact Master Specification;
- one architecture blueprint and decision register;
- focused architecture contracts and stage acceptance records;
- focused feature requirements;
- operational guides and reusable templates.

Before adding a new document, first check whether its content belongs in an existing source of truth. Prefer updating and linking an existing document over creating a near-duplicate.

---

**Revision note — 2026-11-28:** Reorganized the canonical specification as a compact cross-domain brief. Product direction, roadmap, architecture contracts, operational procedures and stage evidence remain in their dedicated source documents. Removed duplicated roadmaps and stale execution instructions from the master brief; no product acceptance scope was changed.

**Revision note — 2026-11-29:** Corrected the Stage 2 integration status and clarified autonomous implementation-agent delivery permissions. No product acceptance scope or runtime ownership contract was changed.

**Revision note — 2026-11-30:** Added the Project Guide entry point and documented the proposed ownership split between DevKit, Multi-AI Aggregator, MCPWorkers and the browser adapter. Updated AI orchestration, MCP transport and delivery planning documents. The new cross-project architecture remains proposed; no runtime feature or product acceptance status was changed.




**Revision note — 2026-12-01 (v1.2.4):** Incorporated the approved UX/UI principles and audit source, recorded F-09 as implemented and locally verified, and clarified that GitHub Actions must not be used for routine validation. PR #24 was subsequently merged into main at b6fb706.


**Revision note — 2026-12-01 (v1.2.5):** Accepted Plan/Code workflow and clarified that collective analysis and Final Agent synthesis precede every Code Mode Worker handoff; Plan Mode never executes; DevKit owns catalogues/profiles/policy intent; MCPWorkers owns supported MCP package provisioning and Worker runtime; Skills are delivered separately from MCP servers. Corrected merged F-09 status.

**Revision note — 2026-12-02 (v1.2.6):** Recorded the accepted MCPWorkers Tool Router v1 as a separate loopback MCP data plane, clarified that Manager API v1 remains control-plane-only, distinguished HTTP Worker routing from the still-proposed Manager-owned stdio transport, and added ADR-0004. Aggregator consumer integration and a real Worker pilot remain pending.

**Revision note — 2026-12-02:** Added the mandatory Workspace Engineering & Optimization readiness phase before resuming Stage 3 product feature delivery. The phase requires evidence-backed workspace inventory, architecture/reliability/security/performance/workflow/UX review, incremental behavior-preserving remediation and an explicit exit decision. No product feature or runtime capability is claimed as implemented.

**Revision note — 2026-12-02 (v1.2.8):** Added project-scoped Agent Profile CRUD IPC and typed preload integration on top of the schema/store foundation merged in PR #33. Full Agent Profile lifecycle, renderer UX, caller-secret provisioning/resolution, Aggregator synchronization and authenticated real Worker E2E remain incomplete.

**Revision note — 2026-12-02 (v1.2.9):** Added DevKit Main Process Tool Router caller provisioning/revocation through the dedicated MCPWorkers caller-admin CLI, encrypted OS-backed token storage, profile-scoped read-only allowlists and sanitized provisioning IPC.

**Revision note — 2026-12-02 (v1.3.0):** Added a dedicated inherited duplex control pipe between DevKit Main Process and Aggregator Main Process. DevKit resolves profile caller tokens only in Main Process and sends them over the pipe; Aggregator owns its MCP client/session lifecycle and returns sanitized discovery metadata. Added project-scoped connect/disconnect/status IPC. The Tool Router service must be running separately; authenticated real Worker E2E, renderer profile UX and lifecycle migration remain open.

**Revision note — 2026-12-02 (v1.3.1):** Added a repeatable isolated cross-repository E2E harness using the actual MCPWorkers Tool Router service, Aggregator MCP client and control-pipe protocol with fixture Manager/Worker HTTP endpoints. Verified authenticated discovery and calls, per-caller denial, sanitized responses, durable audit and session cleanup. This is fixture acceptance, not a live DeepSeek/production Worker pilot; Renderer profile UX and lifecycle migration remain open.
**Revision note — 2026-12-02 (v1.3.2):** Recorded MCPWorkers PR #34: Tool Router now resolves its Manager read token from the active dedicated `tool-router-read` client with exactly `workers.read`, using the Manager Secret Provider and explicit KeePassXC reference. Local interactive KeePassXC provisioning/reference mapping and the live authenticated Worker pilot remain open; the Tool Router correctly fails closed before binding its listener when the client/reference is absent.

**Revision note — 2026-12-03 (v1.3.4):** Added the DevKit-managed Windows Tool Router service Runtime and separate packaged service entrypoint while preserving the caller-admin CLI. Added Manager dependency/readiness gating, process-ownership checks, bounded named-pipe shutdown, reverse-order cleanup and development/packaged sidecar smoke tests. Packaged smoke confirms missing credentials and a locked non-interactive KeePassXC provider fail before the Router listener binds. A headless KeePassXC unlock handoff remains unimplemented; the LocalMCP-only DevKit broker is explicitly not reused. Full authenticated Router startup and live Worker acceptance remain open.
