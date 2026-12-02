# DevKit Project Guide — Agent Entry Point

**Status:** Maintained navigation and project-context index

**Last reviewed:** 2026-12-02

**Audience:** Future AI agents, developers, reviewers and maintainers

**Purpose:** Provide a compact, evidence-oriented map of DevKit and its closely integrated projects. Start here before exploring the repository. This document is a navigation layer, not a replacement for source code, tests, accepted ADRs or specialist specifications.

> Read this guide first. Then open only the authoritative documents and implementation files relevant to the task. Do not scan the entire repository or every document by default.

## 1. Fast start for an agent

For a normal task, use this sequence:

1. Read this guide.
2. Read [Master Product & Architecture Specification](DEVKIT_MASTER_SPEC_v1.2.5.md) for cross-project invariants.
3. Read the one specialist document linked from the relevant section below.
4. Inspect the specific implementation entry points and tests named in this guide.
5. Check the current Git diff/status before editing; preserve unrelated user changes.
6. Implement the smallest useful vertical slice. Run focused tests first.
7. Update the owning document only when behavior, contract, architecture, status or operational knowledge changes.
8. Report what changed, what was tested, what remains unverified and any follow-up work.

Do not run a broad repository audit for a narrowly scoped change. Expand exploration only when evidence shows that the change crosses module or contract boundaries.

## 2. System map

DevKit coordinates specialist tools; it is not intended to reimplement them.

| System | Primary responsibility | Current relationship |
|---|---|---|
| **DevKit** | User-facing workspace and long-term control plane: projects, profiles, approvals, service visibility and integrations | Owns workspace UX and configuration intent |
| **MCPWorkers** | Worker definitions, installation, configuration, lifecycle, health and (planned) MCP tool data plane | Sole target local MCP runtime for new integrations |
| **Multi-AI Aggregator** | Browser-connected AI providers, multi-model requests and response synthesis | Separate application; DevKit integration is currently launch-oriented |
| **Zen Extension** | Browser-side adapter for supported web-chat sessions | Connects browser sessions to Multi-AI Aggregator; not an MCP runtime |
| **Existing LocalMCP / LocalMCP Tunnel environment** | Existing user-owned tooling and workflows | Explicitly out of scope for changes to this architecture; do not inspect, reconfigure, restart, migrate or remove it |

### Target responsibility split (proposed, not fully implemented)

- **DevKit — Control Plane:** owns user-facing configuration, project Agent Profiles, approvals, policy intent, service visibility and lifecycle coordination through supported APIs.
- **Multi-AI Aggregator — Intelligence / Orchestration Plane:** owns provider sessions, parallel model reasoning, critique, synthesis, task state and the agent-side MCP client/tool loop.
- **MCPWorkers — Runtime / MCP Data Plane:** owns Worker processes and exposes approved MCP capabilities through a separately versioned, authenticated transport.
- **Zen Extension — Browser Adapter:** carries requests and responses between supported browser chats and the Aggregator. It does not execute local tools or receive Manager root credentials.

This split is a target architecture under documentation/design work. Do not describe the proposed MCP Gateway or automated tool loop as implemented.

## 3. What is implemented today

The status below is based on the implementation paths and contracts inspected during the 2026-11-30 architecture review, with the F-09 implementation and local acceptance results updated on 2026-12-01. The owning source and tests remain the final authority.

### DevKit

**Stage 2 Unified Workspace:** technically accepted and integrated into `main` for Windows 11 x64. See [Stage 2 acceptance record](architecture/STAGE_2_UNIFIED_WORKSPACE.md).

**Stage 3 Developer Utilities:** F-09 Color Converter & Palette is merged into `main` (2026-12-01, b6fb706). F-10 Port Inspector and F-11 Project Inspector remain planned. Product feature delivery is temporarily paused until the [Workspace Engineering & Optimization readiness phase](plans/WORKSPACE_ENGINEERING_OPTIMIZATION.md) passes; F-10 remains next. See the [F-09 feature specification](features/F-09-color-converter.md) and [Roadmap](ROADMAP.md).

Relevant implementation areas:

- `src/main/mcp/mcp-hub.ts` — existing MCP connection manager. Uses the MCP SDK; handles connection lifecycle, initialization, tool discovery (`tools/list`), stdio and Streamable HTTP connections, credential isolation and sanitized status.
- `src/main/mcp/mcp-ipc.ts` — renderer/main-process boundary for MCP Hub operations.
- `src/main/mcp/registry-client.ts` — MCP Registry discovery.
- `src/main/integrations/mcpworkers-client.ts` — authenticated client for MCPWorkers Public API v1.
- `src/main/integrations/mcpworkers-manager-adapter.ts` — Manager integration adapter.
- `src/main/integrations/mcpworkers-manager-runtime.ts` — owned/external Manager lifecycle handling.
- `src/main/integrations/mcpworkers-credential-broker.ts` — scoped credential resolution.
- `src/main/integrations/multiaggregator-manager.ts` — current Multi-AI Aggregator desktop integration.

**Important boundary:** the existing DevKit MCP Hub discovers tools for its current connection UX, but the inspected IPC/API surface does not yet expose a complete general-purpose agent-facing `tools/call` workflow. Existing Stage 2 direct-connection support must not be confused with the target MCPWorkers-owned local runtime.

### MCPWorkers

Authoritative project: the separate MCPWorkers repository.

Relevant documentation:

- `docs/api/MCPWORKERS-API-v1.md`
- `docs/architecture/WORKER-CONTRACT-v1.md`
- `docs/architecture/WORKER-MANAGER-MVP.md`
- `docs/architecture/INITIAL-WORKER-CAPABILITY-MATRIX.md`

Current Public API v1 is a **Worker control-plane API**. It supports definitions, instances, health, lifecycle, configuration and related management operations under scoped authorization.

**Not implemented in API v1:** a generic MCP endpoint/data plane that forwards MCP initialization, `tools/list`, `tools/call`, cancellation and transport cleanup. Capability matching selects compatible Worker Instances; it does not proxy MCP messages.

The design proposal for this missing capability is in DevKit at [MCPWorkers MCP Transport Proposal](architecture/MCPWORKERS_MCP_TRANSPORT_PROPOSAL.md).

### Multi-AI Aggregator

Authoritative project: the separate Multi-AI Aggregator repository.

Relevant implementation entry points:

- `src/main/zen/bridge.ts` — browser connector/session bridge, model request dispatch, batch handling, cancellation and synthesis request path.
- `src/main/zen/connector-registry.ts` — browser connector registration and session routing.
- `src/main/zen/protocol.ts` — browser bridge protocol types.
- `src/main/synthesis/` — synthesis prompt and supporting logic.
- `src/renderer/use-aggregator-controller.ts` — renderer orchestration/controller.
- `zen-extension/` — browser extension adapter.
- `docs/BROWSER_INTEGRATION_ARCHITECTURE.md`
- `docs/PROVIDER_RUNTIME_ARCHITECTURE.md`

Inspected behavior:

- `sendAll()` dispatches a prompt to the configured model set in parallel.
- Individual task IDs and batch IDs are tracked.
- Single-task and batch cancellation paths exist.
- `synthesize()` is a separate operation that sends collected answers to a selected model for synthesis.

**Not established as implemented:** an automatic end-to-end loop that takes a browser task, runs independent multi-model reasoning, synthesizes a plan, discovers and invokes MCP tools, feeds tool results back into the models, and verifies completion. No Aggregator MCP client/tool dispatcher was found in the inspected paths.

## 4. Authoritative documentation map

Use the owning document; avoid copying its detailed content into this guide.

| Question | Read this source |
|---|---|
| What is DevKit and what are its cross-project invariants? | [Master Specification](DEVKIT_MASTER_SPEC_v1.2.5.md) |
| What should the product become and how should it look/behave? | [Product Vision](PRODUCT_VISION.md) |
| What is implemented, next and deferred? | [Roadmap](ROADMAP.md) |
| What are the platform layers and ownership boundaries? | [Architecture Blueprint](architecture/ARCHITECTURE_BLUEPRINT.md) |
| Which architecture decisions are accepted or proposed? | [Architecture Decisions](architecture/ARCHITECTURE_DECISIONS.md), [formal ADRs](architecture/decisions/) and the [proposed ADR-0003](architecture/decisions/ADR-0003-multi-ai-orchestration-and-mcp-tool-routing.md) |
| How does DevKit integrate MCPWorkers Manager? | [MCPWorkers Integration](architecture/MCPWORKERS_INTEGRATION.md) |
| What is the target MCP transport contract? | [MCPWorkers MCP Transport Proposal](architecture/MCPWORKERS_MCP_TRANSPORT_PROPOSAL.md) |
| What are the MCP/Skills catalogue and trust rules? | [MCP & Skills Libraries](architecture/MCP_AND_SKILLS_LIBRARIES.md) |
| What are the AI-agent architecture and Agent Profile rules? | [AI Agent Development Infrastructure](architecture/AI_AGENT_DEVELOPMENT_INFRASTRUCTURE.md) |
| What are the sequenced implementation work packages? | [AI Agent Development Enablement](plans/AI_AGENT_DEVELOPMENT_ENABLEMENT.md) |
| What is the workspace-wide engineering review and readiness gate? | [Workspace Engineering & Optimization Plan](plans/WORKSPACE_ENGINEERING_OPTIMIZATION.md) |
| What is the current Stage 2 evidence? | [Stage 2 record](architecture/STAGE_2_UNIFIED_WORKSPACE.md) |
| What is the current UX/UI audit and redesign backlog? | [UX/UI Audit & Redesign](UX_UI_AUDIT.md) |
| How do I run local diagnostics and verification from a terminal? | [DevKit CLI](tools/DEVKIT_CLI.md) |
| How should development and validation be performed? | [MVP-first Development Workflow](guides/development-workflow.md) and [Development Guide](guides/development.md) |
| What are security findings and release gates? | [Security Review](guides/SECURITY_REVIEW.md) |

For MCPWorkers implementation details, use the authoritative documents in the MCPWorkers repository listed in section 3. For Aggregator implementation details, use its own `docs/` and source/tests; DevKit documentation must not become a duplicate copy of those projects' internal specifications.

## 5. Status board

### Implemented / verified within stated scope

- DevKit Stage 0 and Stage 1 foundation.
- F-09 Color Converter & Palette MVP: merged into main on 2026-12-01 (b6fb706).
- DevKit Stage 2 Unified Workspace acceptance on Windows 11 x64.
- DevKit MCP Hub connection lifecycle and tool discovery for its existing connection feature.
- DevKit authenticated integration with MCPWorkers Public API v1 for Manager/Worker control-plane operations.
- MCPWorkers Manager API v1 for Worker management and lifecycle.
- Aggregator browser-session bridge, multi-model parallel request dispatch, task tracking, cancellation and explicit synthesis operation.

### In progress — architecture, UX and documentation workstreams

- Workspace Engineering & Optimization phase approved; read-only baseline and evidence-backed review are the next activity. Product feature delivery remains paused until its exit criteria pass. See the [optimization plan](plans/WORKSPACE_ENGINEERING_OPTIMIZATION.md).
- UX/UI audit and incremental redesign of implemented pages; the first Application Shell and Services Hub slice is implemented, while full-page visual and packaged-app verification remains outstanding.
- Aligning DevKit, MCPWorkers and Multi-AI Aggregator responsibilities.
- Specifying the MCPWorkers-owned MCP data plane without duplicating an MCP runtime in DevKit or Aggregator.
- Defining the Aggregator-to-MCPWorkers client contract and browser-chat tool-use flow.
- Defining how DevKit becomes the unified control surface for both specialist applications while preserving their independent ownership.

Documentation updates do not mean the runtime features have been implemented.

### Planned — not yet implemented / accepted

1. A versioned, Manager-owned MCP transport in MCPWorkers.
2. Dedicated least-privilege client authorization for tool invocation, project scope and tool allowlists.
3. An Aggregator MCP client and controlled tool dispatcher that use the MCPWorkers transport.
4. A browser-adapter/tool-use loop for supported web chats, including structured tool request validation, approval, execution results and continuation.
5. A multi-model task workflow: independent analysis, critique, synthesis, bounded execution, result review and final report.
6. DevKit control-plane integration for Aggregator and MCP orchestration: configuration, permissions, service state and task visibility.
7. A narrow end-to-end pilot (initially read-oriented CodeGraph) before broadening the tool catalogue.

### Explicitly not part of this workstream

- Creating a second local MCP runtime inside DevKit or Multi-AI Aggregator.
- Treating MCPWorkers Public API v1 as if it already supported MCP tool transport.
- Directly launching MCP server processes from DevKit or Aggregator.
- Changing, migrating, stopping, restarting or reconfiguring existing LocalMCP / LocalMCP Tunnel user tooling.
- Exposing a loopback MCP endpoint to the public Internet.
- Giving browser extension code Manager root credentials or unrestricted local execution.
- Assuming every web-chat provider supports native MCP or structured tool calls.

## 6. Target request lifecycle

The intended user flow is:

1. User enters a task in a supported browser chat (initial candidate: DeepSeek Free Chat).
2. Zen Extension forwards the task through the existing Aggregator bridge.
3. Aggregator obtains independent analyses from the configured model set.
4. Aggregator synthesizes a plan and records task state.
5. Aggregator requests the approved tool catalogue/capabilities for the selected project profile.
6. The Aggregator MCP client calls the MCPWorkers-owned transport using a dedicated scoped credential.
7. MCPWorkers authenticates and authorizes each request, verifies project/Worker/tool scope, and forwards it to the Manager-owned Worker adapter.
8. Results return to Aggregator, which may request critique/review or another bounded tool step.
9. Aggregator returns a consolidated result and execution evidence to the originating chat.

This is a target flow, not current behavior. A browser chat is a user-facing entry point, not the trusted MCP client. The Aggregator must own and validate the tool-use loop; browser-originated content is untrusted input.

## 7. Security and integration invariants

- MCPWorkers Manager remains authoritative for Worker installation, configuration, process identity, lifecycle and health.
- MCPWorkers Public API v1 remains a control-plane API; the future MCP data plane is a separate versioned contract.
- Aggregator receives only a dedicated least-privilege client credential, never the Manager root token.
- Tool authorization is checked on every invocation and includes client, project/profile, Worker Instance, capability and tool allowlist.
- Browser extension code never receives Manager credentials and cannot directly execute arbitrary local commands.
- Tool schemas and arguments are validated before dispatch; outputs are bounded and sanitized before being placed into model context.
- Mutating or high-impact tools require explicit approval according to policy; read-only does not mean unrestricted.
- Cancellation, timeout, concurrency limits, crash handling and cleanup are end-to-end requirements.
- No automatic replay of a tool call with an unknown outcome.
- Existing LocalMCP / LocalMCP Tunnel user environment remains untouched.
- Current repository state and tests outrank this guide. Accepted ADRs outrank proposals. A proposal is never evidence of implementation.

## 8. Change and documentation rules

- Keep this guide concise and update its status board when a major capability changes state.
- Keep detailed contracts in their specialist documents; link instead of duplicating.
- Update the Master Specification only for cross-domain contracts, ownership boundaries, accepted baseline or source-of-truth changes.
- Use an ADR for durable architectural decisions with meaningful security, lifecycle, compatibility or data consequences.
- Label proposals and unverified assumptions clearly.
- Preserve user edits and unrelated changes. Do not overwrite whole documents when a focused edit is sufficient.
- Follow the repository's MVP-first workflow and Conventional Commit conventions.
- Before claiming completion, cite the changed files, focused tests and remaining limitations in the handoff.

## 9. External project locations

The local workspace used during the 2026-11-30 review exposed these project workspaces:

- DevKit: `C:\Users\Sondr\Projects\DevKit`
- MCPWorkers: `C:\Users\Sondr\Projects\MCPWorkers`
- Multi-AI Aggregator: `C:\Users\Sondr\Projects\Multi-AI Aggregator`

These are local environment paths, not portable repository references. Confirm the active workspace before running commands; do not assume these paths exist on another machine.
