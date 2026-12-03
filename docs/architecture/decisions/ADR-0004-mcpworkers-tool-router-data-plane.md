# ADR-0004 — MCPWorkers Tool Router v1 as a separate MCP data plane

**Status:** Accepted cross-project integration decision

**Date:** 2026-12-02

**Implementation authority:** MCPWorkers ADR-015 and Tool Router v1

## Context

MCPWorkers Public API v1 remains the Manager control plane for Worker Definitions, Instances, health, configuration and lifecycle. It does not forward MCP JSON-RPC requests.

MCPWorkers accepted and merged Tool Router v1 (PR #31, merge commit `5501fe65039e394400d991acfff204261ed4f9e4`). Tool Router is a separate process under `platform/tool-router`, not a Manager API route and not an embedded Manager component. It reads eligible Worker metadata through a dedicated read-only Manager client, resolves opaque credentials through the Manager SecretResolver boundary, and connects directly to explicitly declared, authenticated Worker MCP HTTP endpoints.

The current implementation is loopback-only and supports authenticated Streamable HTTP routing to already-running Worker endpoints. It does not start, stop, install, activate or configure Workers, and it does not provide generic stdio-server provisioning.

## Decision

1. Treat Tool Router v1 as the accepted MCP data plane within the MCPWorkers platform, while keeping Worker Manager as the independent control plane.
2. DevKit continues to use MCPWorkers Public API v1 for Definition/Instance discovery, health, configuration and explicit Worker lifecycle operations. DevKit must not send MCP `tools/list` or `tools/call` through the Manager API.
3. Compatible MCP consumers connect directly to the Tool Router loopback MCP endpoint after an explicit client identity and tool allowlist have been provisioned. The Multi-AI Aggregator remains the first intended external consumer; its client integration is a separate acceptance step.
4. Tool Router v1 enforces caller identity and a per-caller tool allowlist, but its caller contract does not carry a project/profile identity. Until a versioned project-scope contract exists, the consumer must provision a separate caller credential and explicit allowlist per project/profile and must not share a caller token across projects.
5. Keep three authentication boundaries independent:
   - Manager external-client credential, limited to `workers.read` for Tool Router catalogue access;
   - Tool Router caller credential and explicit tool allowlist;
   - per-Worker endpoint bearer credential.
   Never reuse the Manager root token or conflate these credentials.
6. Tool Router v1 may route only to explicitly declared, eligible, authenticated loopback Worker HTTP endpoints. It is not a remote gateway and does not own Worker process lifecycle.
7. DevKit may supervise a Tool Router process only under the separately accepted [ADR-0005](ADR-0005-devkit-tool-router-runtime.md). That authority is limited to the process DevKit starts and can still verify it owns. It does not grant DevKit authority over Worker lifecycle or MCPWorkers Manager internals. DevKit must not create, rotate, retrieve or pass the raw Manager read credential; the Router resolves its dedicated workers.read credential through the MCPWorkers Secret Provider. DevKit UI must not present Tool Router as a Worker Instance or as a Manager API endpoint.
8. The future Manager-owned stdio transport proposal remains separate. It is still required for stdio-backed MCP servers such as CodeGraph; Tool Router v1 does not satisfy that process-ownership requirement.
9. Existing Stage 2 direct MCP connection behavior and existing LocalMCP / LocalMCP-Tunnel user workflows remain unchanged and outside this decision's mutation scope.

## Consequences

- The Services information architecture must distinguish the MCPWorkers Manager, its managed Worker Instances, and the standalone Tool Router data-plane service. Their status and ownership must not be conflated.
- DevKit's per-profile Tool Router caller provisioning/revocation, OS-backed encrypted token storage and Main Process-to-Aggregator control-pipe delivery are implemented. The separate Tool Router process runtime is governed by ADR-0005 and remains a distinct implementation/acceptance item. Because the current caller contract has no project/profile field, consumers must bind a distinct caller credential and allowlist to each project/profile until a scoped contract is added.
- The Manager workers.read client and explicit KeePassXC reference remain MCPWorkers-owned setup. DevKit does not receive or store the raw Manager token.
- Aggregator owns model orchestration and the MCP client/tool loop; MCPWorkers owns Worker lifecycle and the Tool Router security boundary; DevKit owns project profiles, approvals, configuration intent and user-facing visibility.
- A real authenticated Worker pilot and live KeePassXC/Manager startup acceptance remain open. Passing fixture tests does not establish production readiness.

## Normative references

- MCPWorkers: `docs/architecture/ADR-015-WORKER-TOOL-ROUTER.md`
- MCPWorkers: `platform/tool-router/README.md`
- DevKit: `architecture/MCPWORKERS_INTEGRATION.md`
- DevKit: `architecture/MCPWORKERS_MCP_TRANSPORT_PROPOSAL.md`
- DevKit: `architecture/AI_AGENT_DEVELOPMENT_INFRASTRUCTURE.md`
