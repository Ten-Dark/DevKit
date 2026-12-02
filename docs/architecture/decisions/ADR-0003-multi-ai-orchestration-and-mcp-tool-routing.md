# ADR-0003 — Multi-AI Collective Synthesis and Worker Execution Handoff

**Status:** Accepted target architecture for DevKit; cross-project API contracts and implementation remain pending
**Date:** 2026-12-01
**Owners:** DevKit, Multi-AI Aggregator and MCPWorkers maintainers

## Context

Multi-AI Aggregator exists to amplify the intelligence of the originating AI/web-agent session. Configured models collectively analyze, critique and improve the request/initial response; a Final Agent consolidates their work into one stronger result. Models must not execute changes before that collective result exists.

Ownership:
- **DevKit:** user-facing control plane, project context, Agent Profiles, MCP/Skills catalogues, trust/approval intent and sanitized status.
- **Multi-AI Aggregator:** provider/browser sessions, collective analysis, cross-review, synthesis, Final Agent and task lifecycle.
- **MCPWorkers:** Worker Definitions/Instances, supported package provisioning/installation, runtime configuration, process lifecycle, health and future separately versioned MCP transport.

The complete end-to-end flow is not implemented. Aggregator's existing parallel requests and synthesis do not establish the full Plan/Code lifecycle or automatic Worker handoff. MCPWorkers Public API v1 is a Worker control API; it does not provide generic MCP tool transport or package provisioning. DevKit's Aggregator integration remains launch-oriented.

## Accepted decision

Adopt **Collective Intelligence → Final Synthesis → (Code Mode only) Worker Handoff → Verification**.

### Plan Mode
1. Aggregator receives the task and originating-client context.
2. It dispatches the request to configured participating models.
3. Models independently analyze, critique and improve the proposed solution.
4. The Final Agent reconciles differences and synthesizes one coherent answer/plan.
5. Aggregator returns that result to the user/originating client.

Plan Mode performs no Worker handoff, MCP tool invocation or project mutation. It uses context already supplied to the task; live read-only tool access is not implicitly granted.

### Code Mode
1. Aggregator receives the task and Code Mode policy.
2. It runs the same collective analysis, critique and improvement phase as Plan Mode.
3. The Final Agent synthesizes the authoritative solution and creates a structured execution brief: objective, scope, implementation steps, constraints, acceptance criteria, project/profile identity and required capabilities.
4. Only after synthesis completes, Aggregator routes the brief to the Worker associated with the selected execution agent/provider and approved Agent Profile.
5. The Worker executes through assigned MCP capabilities and approved Skills. It cannot choose permissions or discover/install arbitrary tools.
6. Execution evidence, tool results and errors return to Aggregator. The Final Agent performs bounded verification/review and policy-permitted follow-up execution.
7. Aggregator returns one final report to the originating client/user.

The Final Agent is a logical role in Aggregator. It may be assigned to one participating model session; a fourth model is not required. Final synthesis/handoff and Worker tool execution are separate responsibilities.

### Strict execution gate
- No participating model may invoke a Worker or mutate the project during collective analysis or before Final Synthesis.
- The structured Final Agent execution brief is the only entry point into Code Mode execution.
- Aggregator validates mode, task/project identity, Agent Profile, selected Worker and requested capabilities.
- Workers and MCP transport independently enforce authorization; model prompts are not a security boundary.
- If the selected Worker is unavailable or incompatible, fail closed; do not silently substitute another Worker.
- Plan Mode cannot be upgraded by model output. A user must explicitly select Code Mode.
- Mutating, destructive and high-impact operations remain subject to explicit approval or a narrowly scoped, preconfigured policy.
- Cancellation, timeouts, concurrency limits, bounded iterations, output limits, request correlation and truthful indeterminate-result reporting apply end-to-end.
- Unknown tool outcomes are not automatically replayed.

### Ownership

**DevKit — Control Plane**
- Owns the user-facing workspace, project context, task mode/policy intent, Agent Profiles and execution-permission intent.
- Owns MCP and Skills catalogue metadata, canonical source identity, publisher/provenance, version information, review/trust state, project assignment and activation intent.
- Provides approved profile/configuration and Skill content to Aggregator through future documented, versioned contracts.
- Presents sanitized task, Worker and execution state.
- Does not own provider sessions, collective model orchestration, MCPWorkers private package directories or Worker processes.

**Multi-AI Aggregator — Intelligence / Orchestration Plane**
- Owns provider/browser sessions, model dispatch, collective analysis, cross-review, Final Agent synthesis and task state.
- Owns Plan/Code lifecycle and enforces the pre-synthesis execution gate.
- In Code Mode, creates the structured execution brief and routes it through approved MCPWorkers transport to the selected Worker.
- Owns the client-side MCP tool-use loop and bounded feedback/verification process.
- Does not install/manage Worker processes, mutate MCPWorkers Registry files or implement a second MCP server/runtime.

**MCPWorkers — Runtime / MCP Data Plane**
- Owns Worker Definitions/Instances, supported Worker package acquisition/installation, runtime configuration, process identity, lifecycle and health.
- Owns future separately versioned MCP transport and per-invocation authorization.
- Provides only capabilities assigned to the task's approved profile and Worker.
- Does not own model reasoning, provider sessions, Skills catalogue metadata or project-facing orchestration UX.

### MCP server and Skills provisioning

MCP servers and Skills remain separate capability types.

**MCP servers**
- DevKit discovers/catalogues MCP definitions, records provenance/version/compatibility, reviews trust and declares project/profile assignment.
- After explicit approval, supported MCP server packages with a compatible MCPWorkers Worker Definition are provisioned/installed by MCPWorkers into its own managed runtime.
- DevKit must not download packages into MCPWorkers directories or edit its private Registry/configuration.
- Package acquisition/installation requires a separately versioned, authenticated and least-privilege MCPWorkers provisioning contract. Current Public API v1 does not provide it.
- A catalogue entry is not automatically installable as a Worker. Unsupported packaging/transport must be reported; no direct-launch fallback is allowed in the new local Worker path.
- Existing Stage 2 direct MCP connection support and user-managed LocalMCP / LocalMCP-Tunnel installations are not silently migrated or modified.

**Skills**
- DevKit owns Skill catalogue metadata, source/provenance, versions, review state, project assignment and activation intent. Skills are not installed as MCP servers.
- Skill instructions are attached to the Final Agent/execution-agent context; they are not installed as MCP servers or interpreted as MCP tools.
- Approved instruction Skills are delivered by DevKit to Aggregator/Final Agent context through a documented Skill Delivery contract. They guide the agent; they do not grant filesystem, shell, network, secret or MCP permissions.
- Runtime assets/executable dependencies are separately reviewed and provisioned by the runtime that owns their execution. MCPWorkers may own them only as part of a supported Worker/runtime package.
- A Worker must not browse catalogues, fetch arbitrary Skill content or expand its permissions.
- If the target agent/runtime cannot enforce a Skill-related restriction, disclose that limitation; do not claim sandboxing.

### Target request path

Originating AI/Web Chat → Browser Adapter → Multi-AI Aggregator (collective analysis → Final Agent synthesis) → [Plan: user response | Code: structured execution brief] → MCPWorkers transport → selected Worker → approved MCP capabilities.

Execution evidence returns through Aggregator to the Final Agent for verification and one consolidated final report. DevKit supplies project/profile configuration, catalogues, approved Skills, permission intent and visibility through supported contracts. It does not proxy each tool call or duplicate orchestration/runtime internals.

## Security and reliability constraints

- Aggregator uses a dedicated least-privilege client identity, never the Manager root token.
- MCPWorkers authorizes every invocation independently using client identity, project/profile, task mode, Worker Instance, capability and tool allowlist.
- Tool arguments are schema-validated; outputs are bounded, sanitized and treated as untrusted model context.
- Plan Mode has no Worker/tool execution capability.
- Code Mode handoff occurs only after Final Synthesis and is constrained by the selected profile.
- Mutating/high-impact operations require explicit approval or a narrowly scoped, explicitly configured policy.
- Browser extension code never receives privileged credentials or unrestricted local execution.
- Cancellation, timeouts, concurrency limits, iteration budgets, request correlation and cleanup are end-to-end requirements.
- Unknown outcomes are not automatically replayed. A Bridge that loses correlation/ownership must report indeterminate and must not interfere with an unrelated generation.
- Secrets are resolved only through approved secret-provider/runtime boundaries; raw secrets never enter prompts, Skill content, renderer state, project manifests or logs.
- Existing LocalMCP / LocalMCP-Tunnel user tooling and configurations remain untouched.

## Alternatives considered

- **Workers called during collective analysis:** rejected because this bypasses synthesis and creates competing mutations.
- **Plan Mode as read-only Worker mode:** not selected by default. It uses task-provided context; future live read-only research requires a separate capability.
- **Gateway in DevKit or Aggregator:** rejected. MCPWorkers owns local Worker runtime and future MCP tool transport.
- **Workers install their own tools/Skills:** rejected. Workers consume an explicit approved assignment and cannot self-authorize.

## Consequences

The decision preserves Aggregator's collective-intelligence purpose, prevents premature execution, makes Plan/Code intent enforceable, separates reasoning/handoff/runtime, and enables provider-specific Workers such as DeepSeek without creating another orchestrator.

It requires task-mode metadata, a structured Final Agent handoff, versioned MCPWorkers transport and package-provisioning contracts, DevKit-to-Aggregator profile/Skill delivery, provider-to-Worker mapping and tests proving Plan Mode non-execution and Code Mode post-synthesis-only handoff.

## Implementation and promotion conditions

The target workflow and ownership decision is accepted for DevKit documentation. Cross-project APIs and runtime flow are not thereby implemented.

Implementation acceptance requires:
- Versioned task-mode and Final Agent handoff contracts in Aggregator.
- Tests proving Plan Mode never invokes Workers/tools or mutates a project.
- Tests proving Code Mode cannot invoke Workers before Final Synthesis.
- A separately versioned MCPWorkers transport and provisioning contract with per-invocation authorization.
- A DevKit-to-Aggregator contract for Agent Profiles, approved capabilities and Skill delivery.
- A read-only Worker pilot proving MCP initialize/discovery/invocation, cancellation, bounded output and cleanup.
- A provider-specific Worker pilot (DeepSeek Bridge is the initial candidate) with session isolation, request correlation and truthful indeterminate outcomes.
- End-to-end evidence for both modes, including final report and rollback behavior.
- Security, failure, cancellation and ownership review.

Until those conditions pass, describe the architecture as accepted/planned and relevant interfaces as pending. Do not claim end-to-end implementation.
