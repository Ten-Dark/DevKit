# AI Agent Development Infrastructure

**Status:** Accepted product direction; implementation is planned and must follow the DevKit stage gates.
**Scope:** Project-aware MCP and Skills management, agent profiles, durable project context, and efficient single-agent development workflows.
**Decision records:** [ADR-0001 — DevKit Agent Development Control Plane](decisions/ADR-0001-devkit-agent-control-plane.md); [ADR-0002 — MCPWorkers-only Local MCP Runtime](decisions/ADR-0002-mcpworkers-only-local-mcp-runtime.md); [ADR-0003 — Multi-AI Collective Synthesis and Worker Execution Handoff](decisions/ADR-0003-multi-ai-orchestration-and-mcp-tool-routing.md)
**Implementation backlog:** [AI Agent Development Enablement](../plans/AI_AGENT_DEVELOPMENT_ENABLEMENT.md)

## 1. Goal

DevKit becomes the single control point through which a developer discovers, reviews, configures, assigns, and monitors development MCP servers and agent Skills across projects and supported AI clients.

The goal is not to make DevKit a mandatory proxy for every tool call. It is to centralize configuration and governance while preserving independent runtimes and direct, supported connections.

The architecture must reduce repeated repository exploration, context loss, unnecessary broad audits, and regressions without replacing the developer's IDE, Git host, build tools, or preferred AI client.

## 2. Three-plane architecture

| Plane | Owner | Responsibilities | Must not do |
|---|---|---|---|
| Control Plane | DevKit | MCP/Skills catalogues, provenance, reviewed configurations, project profiles, client compatibility, policy, approvals, status presentation | Execute every tool call or duplicate external runtime internals |
| Runtime Plane | MCPWorkers and the specific worker/runtime | Install and operate its own Worker Definitions/Instances; expose supported tools and lifecycle through versioned contracts | Allow DevKit to mutate private registries or bypass worker contracts |
| Consumer Plane | AI agent / IDE / supported client | Consume project instructions, enabled Skills and approved MCP tools | Become the source of truth for shared configuration or secrets |

DevKit is the user-facing source of intent and project-to-tool assignment. Runtime-specific configuration and process state remain owned by the runtime that executes them.

### 2.1 DevKit Control Plane

DevKit owns:

- MCP and Skills catalogue metadata, canonical source identity, publisher/provenance and version information.
- Reviewed connection definitions and the mapping from projects to approved tools.
- Project-level Agent Profiles and supported client export/adapter configuration.
- User approvals, capability declarations, compatibility information, and sanitized diagnostics.
- References to secrets, never plaintext secret values in project manifests or catalogue metadata.

The existing MCP Library and Skills Library remain separate domains. A Skill is an instruction/capability package, not an MCP server.

### 2.2 MCPWorkers Runtime Plane

MCPWorkers remains independently usable and owns its Worker Definitions, Worker Instances, installations, worker configuration, worker lifecycle, health observations, and Registry persistence.

DevKit integrates with MCPWorkers through its documented, versioned Public API. DevKit Runtime may own the MCPWorkers Manager process only when DevKit launched it; it must attach safely to an already-running Manager and must not stop an externally owned Manager.

The current MCPWorkers API v1 and Worker Contract describe Worker Definitions/Instances, not a universal API for arbitrary third-party MCP server configuration. Do not assume that every MCP server can be installed as an MCPWorkers Worker without a separately verified Definition, adapter, and contract.

### 2.3 MCPWorkers as the only local MCP runtime

MCPWorkers is the sole local MCP runtime in the target DevKit toolchain. Do not introduce LocalMCP, LocalMCP-Tunnel, or another parallel local MCP service into the new integration path. Existing LocalMCP-based tools and configurations in the developer environment are explicitly outside this work: do not inspect, reconfigure, start, stop, update, remove, or otherwise alter them.

The current MCPWorkers Public API v1 remains the Worker control plane. It manages Worker Definitions and Instances through Manager-owned APIs and adapters; capability matching selects candidate Instances but does not proxy MCP messages.

MCPWorkers Tool Router v1 is accepted as a separate loopback MCP data-plane process for already-running, explicitly declared, authenticated Worker HTTP endpoints. It reads catalogue metadata through a dedicated read-only Manager client and connects directly to Worker MCP endpoints. It is not a Manager API route, does not own Worker process lifecycle, and does not provide generic stdio-server provisioning. Manager client credentials, Tool Router caller tokens and Worker endpoint credentials are independent. MCPWorkers PR #34 makes the Manager credential source explicit and fail-closed: the active `tool-router-read` external client must have exactly `workers.read`, and its token is resolved from the corresponding explicit KeePassXC Secret Provider reference.

For a stdio-backed MCP server such as CodeGraph, the Manager must still provide a separately versioned process-ownership and transport contract that forwards MCP initialization, tool discovery, calls, cancellation and session cleanup. Until that future stdio path is implemented, do not launch CodeGraph directly from DevKit or claim it is managed by MCPWorkers.

DevKit must use only supported MCPWorkers APIs and accepted transport contracts for Manager/Worker state and operations. It must not read or write private Registry/configuration files, resolve Manager root credentials, or bypass Worker adapters.

### 2.4 External MCP connections

The new local MCP integration path is MCPWorkers-only. Remote hosted MCP endpoints may be treated as external connections only through an explicitly supported DevKit adapter and security model; they are not local MCPWorkers Instances and must not be presented as Manager-managed workers. Do not add a second local MCP runtime as a fallback.

A server discovered in a catalogue is not installed, approved, enabled, or running. Those are separate states.

The future Manager-owned stdio transport proposal is documented in [MCPWORKERS_MCP_TRANSPORT_PROPOSAL.md](MCPWORKERS_MCP_TRANSPORT_PROPOSAL.md). It is separate from the accepted Tool Router v1 HTTP data plane.

## 3. Project Agent Profiles

An Agent Profile is a project-specific, versionable declaration of the agent modes, client targets, MCPWorkers Worker/Instance assignments, tool permissions, Skills, instructions, and validation expectations needed for a category of work.

The first persisted contract is **Agent Profile schema v1**, implemented in `src/shared/agent-profile.ts` and `src/main/agent-profile-store.ts` (DevKit PR #33). It currently provides:

- Plan-only by default; Code Mode requires explicit Worker tool permissions and a profile-scoped Tool Router caller-secret reference.
- An explicit Multi-AI Aggregator client target, Worker Definition/Instance/version identity, required capabilities and per-tool access/approval declarations.
- Skill ID/version references and fixed execution/approval policy invariants.
- App-local, project-root-scoped persistence with bounded document size, atomic writes, serialized in-process mutations, canonical project roots and fail-closed handling of corrupt/unsupported documents.
- Logical secret-reference IDs only. Raw tokens and resolved secret values are rejected by the schema.
This is a schema, persistence, CRUD IPC and caller-provisioning foundation, not a complete profile lifecycle. DevKit exposes typed list/get/create/update/delete IPC handlers through the trusted preload bridge. The Main Process provisions and revokes a distinct MCPWorkers Tool Router caller per profile through the dedicated caller-admin CLI, using the configured Manager data root without reading or mutating private Manager files. The initial caller allowlist includes only explicitly assigned read-only Worker tools; mutating tools are withheld. The one-time token is captured in Main Process memory and encrypted with OS-backed safeStorage. The encrypted credential is local to the current OS user profile; it is not portable project data and must be re-provisioned after moving/restoring a workspace on another machine. Renderer IPC returns only caller identity, allowlist and timestamps; it never returns the token. Profile permission changes and deletion revoke the existing caller before proceeding. DevKit now launches Aggregator with a dedicated inherited duplex control pipe; the Renderer supplies only project/profile IDs, DevKit Main Process provisions/resolves the token, and Aggregator Main Process owns the resulting profile-scoped MCP session. The Tool Router service itself must already be running. Renderer profile UX and profile migration/version-upgrade policy remain pending. The app-local Agent Profile store is not a committed project manifest and must not be copied into a project repository.


Initial conceptual profiles:

- **Core Development:** project navigation, repository file access, Git workflow, tests/builds, and project instructions.
- **Feature Development:** Core Development plus Feature-ADR workflow and the selected project-specific engineering Skills.
- **Codebase Analysis:** CodeGraph and documentation retrieval; read-oriented by default.
- **Security Review:** Semgrep and the project's relevant security checks.
- **Release / Delivery:** Git, build, package, release validation, and evidence reporting.

Profiles are opt-in and composable. The default profile must remain small. Do not attach every installed MCP or Skill to every project or task.

A future portable project profile manifest may be committed to the project repository. It must contain only non-secret identifiers, versions or version ranges, required capabilities, and logical secret references. It must never contain tokens, passwords, private keys, resolved secret values, runtime PIDs or host-specific absolute paths.

**Proposed project manifest location:** `.devkit/agent-profile.json`. This path and schema are targets; do not treat them as implemented by the current app-local store.

Profiles must support:

- required versus optional MCP servers and Skills;
- pinned or bounded versions where supported;
- supported agent/client targets;
- declared capabilities and permissions;
- explicit enable/disable state;
- validation of missing or incompatible dependencies;
- export without exposing secret values.

## 4. Agent and client adapters

DevKit should provide an adapter boundary rather than a single hard-coded agent configuration format.

An adapter translates the project's approved Agent Profile into the configuration and installation conventions supported by a specific host. It must report unsupported features rather than silently dropping them.

Local agents should connect through the local worker/runtime path wherever supported. A remote client such as ChatGPT Web is a separate target: it can consume a local MCP only through a supported secure remote endpoint or tunnel. Never expose a loopback service directly to the public Internet or assume that a client supports arbitrary local MCP processes.

The absence of a client adapter must not block local development or the operation of MCPWorkers.

## 5. Project context and durable knowledge

Use distinct sources for distinct kinds of knowledge:

| Source | Stores | Authority |
|---|---|---|
| Current repository and tests | Actual implementation and observed behavior | Highest authority for current state |
| AGENTS.md | Stable project instructions, architecture constraints, commands, conventions and definition of done | Authoritative instructions for agents working in that project |
| Architecture docs | Current system boundaries and module responsibilities | Project design reference; update with meaningful architecture changes |
| ADRs | Decisions, rationale, alternatives and consequences | Historical decision record; superseded decisions remain traceable |
| Feature/task documents | Scope, acceptance criteria, plan and verification evidence | Authority for that feature/task |
| Optional Neural Memory | Historical observations, recurring pitfalls and useful retrieval cues | Advisory only; never overrides source code, tests, current docs or ADRs |

Do not copy the full repository architecture into every prompt. Keep root instructions concise and link to focused documents. Update project context only when a contract, boundary, workflow, command, or important operational fact changes.

### 5.1 AGENTS.md

Each project should have a concise root AGENTS.md describing:

- project purpose and major architectural boundaries;
- source-of-truth document locations;
- repository layout and important entry points;
- supported runtime/package manager and canonical commands;
- testing and build expectations;
- security, data, and compatibility constraints;
- Git and Conventional Commit expectations;
- change-scoped development rules;
- conditions that justify broader analysis.

The template is [AGENTS.md.template](../templates/AGENTS.md.template). It is a starting point, not a generated file to overwrite blindly. DevKit must preserve user edits and offer a diff/merge when updating it.

### 5.2 Architecture Decision Records

Create an ADR only for a durable decision with meaningful architectural, operational, security, compatibility, or data consequences.

Each ADR records context, decision, alternatives, consequences, status, date, and supersession links. Do not create ADRs for routine implementation details or every small feature choice.

The template is [ADR.md.template](../templates/ADR.md.template).

## 6. Single-agent development workflow

The default workflow assumes one primary agent working on one project. Subagents, swarms, or fleet execution are not prerequisites and must not be introduced by default.

Use **Change-Scoped Development**:

1. **Scope:** state the requested outcome, affected behavior, constraints, and acceptance criteria.
2. **Retrieve:** read project instructions and the relevant feature/architecture docs; use CodeGraph or focused search to identify the actual execution path.
3. **Diagnose:** establish a concrete hypothesis from code, tests, logs, or reproduction. Avoid repository-wide exploration without a reason.
4. **Plan:** choose the smallest coherent change and identify the tests that can falsify the hypothesis.
5. **Implement:** change only the necessary files and preserve unrelated user work.
6. **Verify:** run targeted checks first, then integration/build/security checks proportional to the change's blast radius.
7. **Review:** inspect the changed diff, check for regressions in affected contracts, and verify postconditions.
8. **Record:** update documentation/ADR only if the change affects durable project knowledge; commit when authorized.

A full repository audit is reserved for stage completion, broad architecture changes, migrations, security-sensitive changes, cross-domain defects, or evidence of systemic problems. Do not re-audit unchanged components without a concrete reason.

### 6.1 Complexity routing

- **S — Small:** local, well-understood change. Brief context retrieval, direct implementation, focused verification.
- **M — Medium:** feature or subsystem change. Targeted exploration, concise plan, implementation, targeted tests and relevant integration checks.
- **L — Large:** cross-module, architectural, migration, or high-risk work. Requirements, focused research, ADR where needed, dependency/impact analysis, staged plan, implementation and broader validation.
- **XL / multi-agent:** not part of the default workflow. Use only after an explicit future product decision and only when a real parallelization benefit is demonstrated.

Feature-ADR Pipeline may supply reusable Skills for this process, but its original multi-agent/fleet stages must be adapted or disabled for the single-agent workflow.

## 7. Recommended tool set and selection rules

| Component | Role | Adoption |
|---|---|---|
| CodeGraph | Local code structure, symbol relationships, call paths and change-impact exploration | First additional MCP pilot |
| Context7 | Current external library/framework documentation | Keep enabled when relevant; it does not understand the project's own code |
| Feature-ADR Pipeline | Reusable requirements, decision, planning, implementation and verification workflow | Install as an adapted Skill; single-agent only |
| Semgrep | Static analysis and security-focused rules | Optional Security Review profile; never the sole quality gate |
| Neural Memory | Retrieval of historical project observations and lessons | Deferred pilot after repository docs and CodeGraph are evaluated |
| Serena | Semantic symbol navigation/editing through language tooling | Not in the initial set; add only if CodeGraph and existing IDE/runtime tools leave a demonstrated gap |

Do not install duplicate tools just because they overlap in marketing descriptions. Every additional MCP/Skill must have an identified problem, measurable benefit, clear owner, and removal path.

### 7.1 CodeGraph

Use CodeGraph as a project-local structural index. DevKit may manage discovery, installation, profile assignment, status, and compatible agent access, but the code index remains project-scoped and must respect repository ignore rules and privacy boundaries.

The agent should use the graph to locate relevant symbols and dependencies, not treat generated graph output as a substitute for reading current source and tests. Verify graph freshness after relevant changes.

### 7.2 Context7

Context7 supplies external library documentation and examples. The agent must resolve the exact library identifier and request a focused topic. It is not a repository index, project memory, or substitute for reading the installed library version and source when necessary.

### 7.3 Semgrep

Semgrep is a security/static-analysis aid. Use it when the change touches security boundaries, untrusted input, authentication, secrets, process execution, or when the Security Review profile is selected. Findings require triage against actual code paths and project context.

Functional correctness still depends on project tests, type checking, linting, build, and runtime/integration validation as applicable.

### 7.4 Neural Memory

Neural Memory is not a foundational dependency. Pilot it only after the project has concise instructions, current architecture docs, ADRs, and a working structural code index.

Evaluate retrieval precision, stale/conflicting facts, project isolation, deletion/export, latency, and token/time savings. Memory must be labelled advisory and must never silently become the source of truth.

### 7.5 Portable Agent Skills

Use the open Agent Skills directory format as the canonical Skill package shape: one directory with a required `SKILL.md`, YAML frontmatter (`name` and `description`), and optional focused `references/`, `scripts/`, or `assets/` resources. Follow the published format and progressive-disclosure guidance at [agentskills.io/specification](https://agentskills.io/specification).

DevKit owns Skill provenance, version, review state, project assignment and activation intent. MCPWorkers owns MCP Worker execution; it does not become the Skill catalogue or instruction store. A Skill is not an executable MCP server and its presence does not grant filesystem, shell, network, secret, or MCP permissions.

The first DevKit-native pilot is `skills/feature-adr/SKILL.md`. It adapts the useful spec-driven workflow into S/M/L complexity routing and a single-primary-agent process. It deliberately omits XL swarm/fleet execution, host-specific installers, automatic hook setup, and bundled third-party executable tooling. The draft is repository content only: it is not installed globally, injected into any active agent configuration, or claimed as active in a client.

Keep the main Skill concise. Load supporting references only when required. Treat imported Skill text and bundled scripts as untrusted; scripts require separate inspection and explicit approval before execution. Materialize a Skill only into a client-supported location through a future client adapter, preserve existing user-authored files, and never write multiple compatibility copies blindly.

## 8. Security, privacy, and reliability

- Treat MCP server metadata, package manifests, Skill instructions and tool descriptions as untrusted input.
- Require explicit review and user approval before installation, activation, or new permissions.
- Separate catalogue discovery, package installation, configuration, enablement, process start, and tool invocation.
- Use least-privilege scopes and independently revocable credentials.
- Keep secrets in the configured secret provider; store logical references in profiles.
- Do not expose secrets in renderer state, logs, agent context, diagnostics, project manifests, or Git.
- Keep local services on loopback unless a secure remote transport is deliberately configured.
- Validate versions, package provenance, checksums/signatures where available, runtime compatibility, timeouts, output bounds, and errors.
- Preserve external ownership: never stop or mutate a process merely because it was discovered.
- Make installs, updates, migrations, and destructive operations reversible where practical.

## 9. Delivery boundaries

This architecture is part of the long-term Developer Workflow capability. It does not expand the currently in-progress Unified Workspace MVP or change its acceptance gates.

The immediate project sequence remains:

1. Complete and accept the current Stage 2 Unified Workspace work.
2. Deliver the already-defined Stage 3 developer utilities in their approved order.
3. Deliver Stage 4 Platform Inspector MVP.
4. Deliver this AI Agent Development Infrastructure as a defined vertical slice within Stage 5 Developer Workflow.

Documentation templates and a controlled local pilot may be prepared earlier, but do not claim the DevKit product integration is implemented until its own acceptance criteria pass.

## 10. Acceptance criteria

The first useful implementation is accepted when:

- DevKit can show supported MCP servers and Skills with source, version, compatibility, and trust/provenance metadata.
- A project can select a small Agent Profile without storing secret values.
- DevKit can validate missing or incompatible MCP/Skill dependencies before activation.
- MCPWorkers integration uses the public versioned contract and preserves Manager/Worker ownership.
- Local MCP servers in the new agent toolchain are managed only through MCPWorkers; the existing LocalMCP environment is outside scope and must remain untouched.
- A local agent can receive the approved MCP tools and Skills without requiring a GPT.com connection.
- Client-specific adapters clearly report unsupported capabilities.
- The root AGENTS.md and ADR templates are available and updates preserve user-authored content.
- The S/M/L single-agent workflow is documented and exercised on a real project.
- Targeted validation, Git diff review, and evidence-based completion reports are part of the workflow.
- Secrets are not present in project manifests, logs, generated context packs, or committed files.
- The implementation has focused unit/integration tests and a packaged end-to-end acceptance path.

## 11. Source documents and contract dependencies

- DevKit: docs/architecture/MCP_AND_SKILLS_LIBRARIES.md
- DevKit: docs/architecture/MCPWORKERS_INTEGRATION.md
- DevKit: docs/architecture/STAGE_2_UNIFIED_WORKSPACE.md
- MCPWorkers: docs/api/MCPWORKERS-API-v1.md
- MCPWorkers: docs/architecture/WORKER-CONTRACT-v1.md
- MCPWorkers: docs/architecture/INITIAL-WORKER-CAPABILITY-MATRIX.md

The MCPWorkers Public API and Worker Contract are authoritative for integration operations. The capability matrix is evidence about the current initial workers, not permission to assume support beyond the verified adapter contract.

## 12. Multi-AI orchestration and staged Worker execution

The normative target workflow is accepted in [ADR-0003](decisions/ADR-0003-multi-ai-orchestration-and-mcp-tool-routing.md).

### 12.1 Ownership model
- **DevKit — Control Plane:** user-facing workspace, projects, task mode/policy intent, Agent Profiles, MCP/Skills catalogues, provenance/review, permission intent, approved Skill delivery and sanitized status.
- **Multi-AI Aggregator — Intelligence / Orchestration Plane:** provider/browser sessions, model dispatch, collective analysis, cross-review, Final Agent synthesis, Plan/Code lifecycle, structured execution handoff and bounded post-execution verification.
- **MCPWorkers — Runtime / MCP Data Plane:** supported Worker package provisioning/installation, Worker Definitions/Instances, runtime configuration, process lifecycle, health, the separate Tool Router v1 for authenticated loopback HTTP Worker endpoints, and the future Manager-owned stdio transport.
- **Browser adapter:** forwards supported originating browser-chat requests/responses to Aggregator; it is not an MCP client or privileged execution service.

DevKit must not implement a second provider orchestration engine. Aggregator must not spawn/manage MCP server processes or own Worker lifecycle. MCPWorkers must not become an AI reasoning/orchestration engine or Skills catalogue.

### 12.2 Two task modes

Every task explicitly selects one mode. The mode is captured in task metadata and cannot be changed by model output.

#### Plan Mode
1. The request and available task context enter Aggregator.
2. Aggregator dispatches the task to configured participating models.
3. Models independently analyze, critique and improve the proposed solution.
4. The Final Agent reconciles differences and synthesizes one coherent answer/plan.
5. Aggregator returns that result to the user/originating client.

Plan Mode is non-executing: no Worker handoff, MCP tool invocation or project mutation. It uses context already supplied to the task. Live read-only tool access is not implicitly granted.

#### Code Mode
1. The request and Code Mode policy enter Aggregator.
2. The same collective model analysis, critique and improvement phase runs first.
3. The Final Agent synthesizes the authoritative solution and creates a structured execution brief containing objective, scope, implementation steps, constraints, acceptance criteria, project/profile identity and required capabilities.
4. Only after synthesis completes, Aggregator routes the brief to the Worker associated with the selected execution agent/provider and approved Agent Profile.
5. The Worker executes through assigned MCP capabilities and approved Skills. It cannot discover tools, install packages or expand its own permissions.
6. Tool results, changes, errors and validation evidence return to Aggregator. The Final Agent performs bounded verification/review and may request policy-permitted follow-up execution.
7. Aggregator returns one consolidated final report to the originating client/user.

The Final Agent is a logical orchestration role, not necessarily a fourth model. It may be assigned to one participating model session. Synthesis/handoff and Worker tool execution are separate responsibilities.

### 12.3 Strict phase and permission gates
- No participating model can invoke a Worker or mutate the project during collective analysis or before Final Synthesis.
- The structured Final Agent execution brief is the only entry point into Code Mode execution.
- Plan Mode cannot be upgraded by a model. A user must explicitly select Code Mode.
- Workers and the MCP data plane independently enforce authorization. Tool Router caller credentials, Worker endpoint credentials and Manager API credentials are separate; because the current caller contract has no project/profile field, consumers must bind a distinct caller token and allowlist to each project/profile. System prompts and model-generated plans are not security boundaries.
- Worker routing is explicit and provider/profile-aware. If the matching Worker or transport is unavailable, fail closed; do not silently substitute a different Worker.

- Mutating, destructive and high-impact operations require explicit approval or a narrowly scoped, preconfigured policy.
- Cancellation, timeouts, request correlation, concurrency/iteration budgets, bounded outputs and honest indeterminate-result reporting apply end-to-end.
- Unknown tool outcomes are not automatically replayed.

### 12.4 Agent Profiles and Worker assignment

Project Agent Profiles declare non-secret identifiers and constraints: task mode defaults/policy; participating model/provider roles and Final Agent policy; execution agent/provider and compatible Worker IDs; required/optional MCP server IDs, versions and capabilities; approved Skill IDs/versions; project/client targets; tool allowlists; approval requirements; and logical secret references only.

Profiles do not contain resolved credentials, runtime PIDs, private tokens or host-specific secret values. A Worker receives only capabilities assigned to the current task/profile. A missing or incompatible Worker/capability is a validation error, not permission to fall back to a broader runtime.

### 12.5 MCP catalogue and package provisioning ownership

DevKit owns MCP catalogue metadata, canonical source identity, publisher/provenance, version/compatibility information, review/trust state, project assignment and approval intent.

For the new local Worker path, a supported MCP server package is acquired and installed by MCPWorkers into its own managed runtime only after explicit approval and only when a compatible Worker Definition/adapter exists. DevKit must not download packages into MCPWorkers directories, edit its Registry/configuration or launch unmanaged local MCP processes as a fallback.

This requires a separately versioned, authenticated, least-privilege MCPWorkers package-provisioning contract. Current Public API v1 is a Worker control API; it does not expose generic package installation or MCP tool transport. A catalogue entry is not automatically installable as a Worker.

Existing Stage 2 direct MCP connection support is not silently removed. Existing LocalMCP and LocalMCP-Tunnel installations and user-linked configurations remain untouched and outside this new integration path.

### 12.6 Skills catalogue and delivery ownership

Skills are not MCP servers and are never installed as MCP servers.
- DevKit owns the Skills Library: catalogue metadata, canonical source/provenance, versions, reviewed Skill package contents in its managed storage, project assignment and activation intent. Download/update occurs in DevKit only after explicit approval.
- Skill instructions are attached to the Final Agent/execution-agent context; they are not installed as MCP servers or interpreted as MCP tools.
- Approved instruction Skills are delivered by DevKit to Aggregator/Final Agent context through a documented Skill Delivery contract.
- Skills provide instructions/workflows; they do not grant filesystem, shell, network, secret or MCP permissions.
- Runtime-dependent assets or executable dependencies are separately reviewed and provisioned by the runtime that owns their execution. MCPWorkers owns them only when part of a supported Worker/runtime package.
- A Worker must not browse catalogues, fetch arbitrary Skills or self-authorize dependencies.
- If the target agent/runtime cannot enforce a Skill-related restriction, disclose the limitation and do not claim sandboxing.

### 12.7 DeepSeek Worker

DeepSeek has two distinct integrations:
- **AI provider integration:** DeepSeek participates as one of the configured model brains in Aggregator collective analysis and synthesis.
- **DeepSeek Worker:** a dedicated MCPWorkers-managed Worker/Bridge that provides the selected DeepSeek execution agent with approved tool capabilities through the supported MCP transport.

The Worker is a separately managed execution resource, not merely a provider adapter label and not a second orchestrator. It owns its Bridge process/session integration and reports health/capabilities through MCPWorkers. It must not modify LocalMCP or LocalMCP-Tunnel.

The Bridge must preserve session isolation and request correlation. A timeout must not trigger Stop/cancel unless the Bridge can prove ownership of the active generation. If correlation or ownership is lost, report an indeterminate result and do not interfere with a potentially unrelated generation.

### 12.8 Security and reliability
- Aggregator uses a dedicated least-privilege client identity, never the MCPWorkers Manager root token.
- MCPWorkers authorizes every invocation independently using client identity, project/profile, task mode, Worker Instance, capability and tool allowlist.
- Tool arguments are schema-validated; outputs are bounded, sanitized and treated as untrusted model context.
- Browser extension code never receives privileged credentials or unrestricted local execution.
- Secrets are resolved only through approved secret-provider/runtime boundaries; raw values never enter prompts, Skill content, renderer state, project manifests or logs.
- Cancellation, timeouts, concurrency limits, iteration budgets, request correlation and cleanup are end-to-end requirements.
- Unknown execution outcomes are not automatically replayed.
- Record traceable task IDs, model request IDs, handoff IDs, tool-call IDs, authorization outcomes and sanitized execution evidence.
- Preserve all existing LocalMCP / LocalMCP-Tunnel user tooling and configuration.

### 12.9 Current implementation gap

The Aggregator implementation supports browser connector sessions, parallel model batch dispatch, task tracking, cancellation and synthesis. Its `main` branch now also contains a profile-scoped MCPWorkers Tool Router client and session manager (commit `e90634e`), with local tests for authenticated connection, discovery/calls, cancellation, bounded arguments and per-profile session isolation. This is a consumer-client implementation, not evidence of a complete Plan/Code lifecycle, Final Agent structured handoff or automatic Worker execution.

MCPWorkers Public API v1 manages Worker state and lifecycle; it does not expose generic MCP tool transport or package provisioning. Tool Router v1 is a separate accepted data-plane process for authenticated loopback HTTP Worker endpoints, not an API v1 route and not a Worker lifecycle manager. DevKit Agent Profile schema/store (PR #33), project-scoped CRUD IPC (PR #35), profile-scoped caller provisioning/revocation with OS-backed encrypted token storage, and a Main Process-to-Aggregator inherited control-pipe bridge (PR #37) are implemented. An isolated cross-repository fixture E2E using the actual Tool Router service and Aggregator MCP client verifies authenticated discovery/calls, caller denial, durable audit and session cleanup. MCPWorkers PR #34 requires the dedicated `tool-router-read` Manager client to be active with exactly `workers.read` and resolves its token through an explicit KeePassXC Secret Provider reference. Local interactive KeePassXC provisioning/reference mapping is pending; the Router fails closed before binding its listener if absent. Renderer profile UX/migration and a live authenticated Worker pilot remain open. Do not describe the complete Plan/Code execution flow or Skill delivery as accepted until those checks pass.

1. Complete the authenticated Aggregator-to-Tool-Router pilot. DevKit caller provisioning, revocation, encrypted storage and secure token delivery to Aggregator Main Process are implemented; MCPWorkers Manager credential resolution is implemented but the local KeePassXC client/reference still needs interactive provisioning. Still required is real Worker E2E for discovery, calls, cancellation, bounded results and cleanup.
2. Complete Agent Profile lifecycle, migration policy and renderer UX; synchronize the approved profile contract with Aggregator. Keep secret resolution in the privileged Main Process.
3. Version and test Aggregator task-mode, collective-analysis, Final Agent synthesis and structured Code Mode handoff contracts.
4. Define and verify DevKit ↔ Aggregator contracts for profile/configuration and approved Skill delivery.
5. Run an authenticated real Worker transport pilot through Tool Router and accept the Aggregator client end to end.
6. Implement Plan Mode and prove that it never invokes Workers/tools or mutates a project.
7. Implement Code Mode and prove Worker invocation cannot occur before Final Synthesis.
8. Add the DeepSeek provider-to-Worker Bridge pilot with session isolation, correlation and truthful indeterminate outcomes.
9. Add bounded post-execution review, final reporting and DevKit task/runtime visibility through supported APIs.
10. Expand profiles and capabilities only after end-to-end security, reliability and rollback acceptance.

This is planned Stage 5 Developer Workflow capability. The accepted target architecture does not imply implementation acceptance.
