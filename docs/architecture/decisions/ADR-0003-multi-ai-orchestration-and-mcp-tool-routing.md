# ADR-0003 — Multi-AI Orchestration and MCP Tool Routing Ownership

**Status:** Proposed — requires review and cross-project contract validation

**Date:** 2026-11-30

**Owners:** DevKit, Multi-AI Aggregator and MCPWorkers maintainers

**Related:** [ADR-0001](ADR-0001-devkit-agent-control-plane.md), [ADR-0002](ADR-0002-mcpworkers-only-local-mcp-runtime.md), [AI Agent Development Infrastructure](../AI_AGENT_DEVELOPMENT_INFRASTRUCTURE.md), [MCPWorkers MCP Transport Proposal](../MCPWORKERS_MCP_TRANSPORT_PROPOSAL.md)

## Context

The target developer workflow needs to accept a task from a supported AI web chat, use multiple models to reason about it, invoke approved local MCP tools, feed execution evidence back into the reasoning process and present one result.

The ecosystem already contains three specialist applications:

- DevKit provides the user-facing workspace, MCP catalogue/connection UX, Agent Profile direction and MCPWorkers Manager integration.
- Multi-AI Aggregator provides browser-connected model sessions, parallel model requests, task tracking, cancellation and a separate synthesis operation.
- MCPWorkers provides Worker definitions, installation/configuration, process lifecycle, health and a versioned control-plane API.

The current implementation does not yet provide the complete end-to-end flow. MCPWorkers Public API v1 is a Worker control-plane API and does not provide generic MCP tool transport. Aggregator's inspected implementation does not yet contain a complete MCP client/tool-use loop. DevKit's current Aggregator integration is launch-oriented.

Implementing overlapping orchestration or MCP runtime features in each application would create duplicate registries, credentials, lifecycle ownership and security boundaries.

## Proposed decision

Adopt the following target ownership model:

1. **DevKit — Control Plane**
   - Remains the single user-facing workspace and intended control surface.
   - Owns project Agent Profiles, configuration intent, user approvals/policy intent, service visibility and task/execution visibility.
   - Coordinates specialist applications only through documented, versioned APIs.
   - Does not own provider sessions, model orchestration or Worker process execution.

2. **Multi-AI Aggregator — Intelligence / Orchestration Plane**
   - Owns AI provider/browser sessions, independent model analysis, critique, synthesis, task orchestration and the agent-side MCP client/tool-use loop.
   - Uses a thin MCP client to consume the MCPWorkers transport.
   - Does not spawn/manage MCP server processes, own Worker lifecycle or implement a second MCP server/runtime.

3. **MCPWorkers — Runtime / MCP Data Plane**
   - Remains authoritative for Worker definitions, packages, configuration, process identity, lifecycle and health.
   - Owns the future separately versioned MCP transport and per-invocation authorization.
   - Does not own model reasoning, provider sessions or project-facing orchestration UX.

4. **Zen Extension — Browser Adapter**
   - Forwards supported browser-chat requests and responses to Aggregator.
   - Does not execute local tools, host an MCP server or receive privileged Manager credentials.

The intended flow is:

`Browser Chat → Zen Extension → Multi-AI Aggregator → MCPWorkers MCP Transport → Manager-owned Worker`

DevKit configures the project profile and policy and presents ecosystem state. It does not proxy each tool call.

## Security and reliability constraints

- The Aggregator receives a dedicated least-privilege client credential, never the Manager root token.
- MCPWorkers authorizes every tool invocation independently using client identity, project/profile, Worker Instance, capability and tool allowlist.
- Tool arguments are schema-validated; tool outputs are bounded, sanitized and treated as untrusted model context.
- Mutating or high-impact operations require explicit approval or a narrowly scoped, explicitly configured policy.
- Browser extension code never receives privileged credentials or unrestricted local execution.
- Cancellation, timeouts, concurrency limits, iteration budgets and cleanup are end-to-end requirements.
- A tool call with an unknown outcome is not automatically replayed.
- Existing LocalMCP / LocalMCP Tunnel user tooling remains untouched and is not part of this integration path.

## Alternatives considered

### Put the MCP Gateway in DevKit

Rejected as the target architecture. DevKit already has a Stage 2 MCP Hub for its existing direct-connection feature, but making it the new general-purpose local MCP runtime would conflict with ADR-0002, duplicate runtime responsibilities and place Worker execution outside MCPWorkers ownership.

### Put an MCP server/runtime inside Multi-AI Aggregator

Rejected. Aggregator should be a client/orchestrator of approved tools, not another MCP runtime. A thin MCP client and dispatcher are required; a second server, process manager or Worker registry is not.

### Connect browser extension directly to MCPWorkers

Rejected. Browser extension code is an untrusted browser boundary and must not hold local runtime credentials or become a privileged execution client. Aggregator is the trusted local application boundary for tool orchestration.

### Keep the current launch-only integration indefinitely

Not selected as the target. It remains the current implementation until a richer versioned control/task integration is designed and accepted. DevKit must not claim deeper management before that work exists.

## Consequences

Positive:

- One owner for Worker lifecycle and MCP tool transport.
- One owner for AI provider sessions and multi-model orchestration.
- One user-facing control plane without duplicating specialist application internals.
- Clear trust boundary between browser content, model output, orchestration and local execution.
- A narrow read-only end-to-end pilot can validate the design before broader implementation.

Costs and risks:

- Requires a new MCPWorkers transport contract and scoped authorization model.
- Requires a tested Aggregator MCP client/tool-use loop.
- Requires provider-specific browser adapter validation; native MCP support must not be assumed.
- Requires a supported DevKit ↔ Aggregator integration contract for configuration and status.
- Cross-project versioning, cancellation and diagnostics must be coordinated.

## Acceptance and promotion conditions

This ADR must remain Proposed until all of the following are reviewed and agreed:

- The MCPWorkers transport contract and authorization model are versioned and accepted by MCPWorkers.
- A read-only Worker pilot proves MCP initialization, discovery, invocation, cancellation, bounded output and cleanup.
- Aggregator proves a client integration against the accepted transport without spawning Worker processes.
- At least one browser provider path passes an end-to-end test, including truthful tool-execution reporting.
- DevKit's control/status integration is defined without private-file access or duplicated registries.
- Security, failure, cancellation and rollback behavior are documented.

A documentation update or isolated prototype is not implementation acceptance. When accepted, update this ADR status, the Architecture Decision Register and all owning project specifications.
