# ADR-0005 — DevKit-managed MCPWorkers Tool Router Runtime

**Status:** Accepted
**Date:** 2026-12-03; W0-09 implementation accepted 2026-12-06
**Scope:** Windows x64 implementation baseline; other platforms require separate acceptance
**Depends on:** [ADR-0004](ADR-0004-mcpworkers-tool-router-data-plane.md), MCPWorkers ADR-015

## Context

MCPWorkers Tool Router v1 is an implemented standalone MCP data-plane service. It is not part of Manager API v1 and does not own Worker lifecycle. DevKit already contains the profile-scoped caller provisioning/revocation path, encrypted caller-token storage, and the Main Process-to-Aggregator control-pipe integration. However, DevKit currently packages only the caller-admin CLI entrypoint; it does not package or supervise the Router service process.

ADR-0004 intentionally withheld process lifecycle authority until a separate process/credential contract was accepted. This ADR supplies that contract without moving Tool Router implementation or Worker execution ownership into DevKit.

## Decision

### 1. Ownership

1. MCPWorkers continues to own the Tool Router implementation, service behavior, authorization boundary, audit behavior and compatibility contract.
2. DevKit may own the lifecycle of a Tool Router process that it explicitly starts through its ProcessManager. This is process supervision only; it does not make DevKit the Tool Router implementation owner.
3. Manager and Tool Router are two independent services with independent process identities, health and ownership records.
4. Manager remains the Worker control plane. Tool Router remains the MCP data plane. Neither service may supervise or embed the other.
5. DevKit must never start, stop, restart, install, activate, configure or otherwise take ownership of Worker Instances through the Tool Router.
6. A Manager already running outside the current DevKit session remains external. DevKit may start its own Router against that compatible Manager, but must never stop or claim ownership of the external Manager.
7. A Router process started outside the current DevKit session is not eligible for automatic termination. A port conflict or unverified process identity is reported as external/unknown and fails closed; DevKit does not kill it or silently adopt it.

### 2. Startup and dependency order

1. Router startup is permitted only after the configured Manager endpoint has passed the existing authenticated/compatible Manager health check.
2. This applies whether Manager is external or was started and is owned by the current DevKit session.
3. DevKit starts Router only after validating the existing configured MCPWorkers data root and packaged service entrypoint. It must not guess between multiple data roots or create a new Manager store.
4. Router startup itself must resolve the dedicated Manager read credential and complete its Manager catalogue check before binding the listener. Missing credentials, an unavailable/locked Secret Provider, an incompatible Manager or a failed catalogue check prevent listener startup.
5. DevKit waits for the Router's loopback /healthz endpoint before reporting the service ready or passing its endpoint to Aggregator.
6. Router startup is explicit through the Services action or a Code Mode workflow that has already passed profile and policy gates. It must not start unconditionally merely because DevKit launches.
7. The service endpoint is fixed to IPv4 loopback: http://127.0.0.1:43128/mcp. Manager access remains fixed to http://127.0.0.1:43127. No arbitrary host, URL, port-forward, tunnel or remote endpoint is accepted in this integration.

### 3. Process packaging and shutdown

1. DevKit must package two distinct Tool Router entrypoints:
   - the existing caller-admin CLI entrypoint, preserving its current packaged path and behavior;
   - a separate service entrypoint built from MCPWorkers platform/tool-router/src/main.ts.
2. The service process is launched through the Electron-bundled Node runtime with ELECTRON_RUN_AS_NODE=1, the serve command, and a minimal validated environment. The existing caller-admin CLI must not be repurposed as the long-running service entrypoint.
3. The only required runtime configuration is the already validated MCPWORKERS_DATA_ROOT, fixed loopback Manager URL, and fixed Router port. No raw Manager token, caller token, Worker endpoint credential or KeePassXC password may appear in process arguments, ordinary environment configuration or persisted runtime metadata. The unlock pipe locator and random one-use broker capability are the only transient bootstrap values passed to the Router environment; the Worker Manager secret module captures and immediately deletes them from process.env.
4. The Windows process-control adapter does not provide graceful shutdown. Therefore MCPWorkers Tool Router must support a session-scoped named-pipe shutdown handshake, equivalent in principle to the existing Manager Runtime contract:
   - DevKit creates a random pipe path for the current start attempt;
   - Router connects and sends a bounded READY handshake;
   - DevKit sends a bounded shutdown request;
   - Router closes its HTTP server, MCP sessions and audit resources before exiting;
   - DevKit waits for exit and uses the verified process handle for bounded fallback termination only when necessary.
5. The pipe path is transient process-control metadata, not a credential. It must not be persisted or logged.
6. If startup or shutdown ownership becomes unobservable, DevKit reports an unknown/blocked state and does not terminate an unverified PID.

### 4. Credential boundaries

The following identities remain independent:

- **Manager read credential:** a dedicated MCPWorkers external client with exactly workers.read, provisioned through the supported MCPWorkers bootstrap workflow and mapped to an explicit KeePassXC Secret Provider reference.
- **Tool Router caller credential:** a per-project/profile caller token with an explicit tool allowlist, provisioned by DevKit through the caller-admin CLI and stored only in DevKit's OS-backed encrypted secret store.
- **Worker endpoint credential:** an opaque per-Worker credential reference resolved by the MCPWorkers Secret Provider when routing to that Worker.

DevKit must not create, rotate, retrieve, log, pass in process arguments, or persist the raw Manager read token. The Router process resolves it through the MCPWorkers Secret Provider using the dedicated external-client reference. For headless startup, the separate DevKit Tool Router Unlock Broker may provide a one-use KeePassXC database master password only for `mcpworkers-manager / tool-router-manager-read`. It uses a current-user-only named pipe, OS-verified Router PID, random one-use capability with a 30-second expiry after Router PID binding, exact credential identity and bounded frames. The password is requested through the secure console prompt and is never placed in the Router environment, Manager API payloads, Renderer state or logs. This broker is distinct from the LocalMCP upstream Credential Broker and must not be reused for Worker endpoint credentials or DSB-11.

Caller tokens are delivered only from DevKit Main Process to Aggregator Main Process over the existing inherited control pipe. They must not enter Renderer state, project files, logs, generic IPC payloads or process arguments. Each profile receives a distinct caller identity and allowlist until the Tool Router contract explicitly supports project/profile scoping.

### 5. Health and status semantics

1. Manager process/health, Router process/health and Worker availability are separate signals.
2. DevKit's Router service readiness probe uses only the loopback /healthz endpoint. A healthy Router means its own service is listening; it does not mean any Worker is available.
3. Authenticated /health/workers diagnostics remain caller-scoped and must not be treated as the Router process readiness endpoint.
4. A Router process can be running while one or more Workers are unavailable. Surface those states independently.
5. A Router process crash must not cause DevKit to restart Manager or alter Worker lifecycle.

### 6. Failure behavior

- Missing or ambiguous Manager data root: do not launch.
- Manager unavailable or incompatible: do not launch Router.
- Missing/locked Manager Secret Provider reference: Router fails before binding; report a sanitized actionable state.
- Port already occupied by an unverified process: do not attach, kill or overwrite it.
- Router readiness timeout: request bounded graceful shutdown, then verify process ownership before fallback termination.
- Process identity lost: stop automation and report unknown ownership; do not kill by persisted PID.
- Router stop must complete before DevKit stops a Manager process that it owns.
- When Manager is external, Router shutdown must leave Manager untouched.

## Implementation sequence

1. Build/package the standalone service entrypoint without changing the existing caller-admin CLI path.
2. Add the Tool Router named-pipe graceful-shutdown contract in MCPWorkers and test it independently.
3. Add a dedicated DevKit McpWorkersToolRouterRuntime and service adapter using ProcessManager.
4. Register the Router service separately from Manager and wire explicit start/stop plus independent health/ownership status.
5. Enforce shutdown ordering: Aggregator MCP session cleanup, DevKit-owned Router shutdown, then DevKit-owned Manager shutdown.
6. Add development and packaged sidecar smoke tests, including external Manager attachment, missing KeePassXC reference, port conflict, startup timeout, crash and unknown-ownership cases.

## Acceptance criteria

- The caller-admin CLI remains functional at its existing packaged path.
- The service entrypoint is present in development and packaged resources as a distinct artifact.
- Router binds only to 127.0.0.1:43128; Manager remains at 127.0.0.1:43127.
- Router cannot start before Manager readiness or without its dedicated workers.read credential.
- No raw Manager, caller or Worker token appears in process arguments, environment, logs, renderer state or persisted runtime metadata.
- Router start/stop/health/ownership are independent from Manager and Worker Instance status.
- The headless KeePassXC Unlock Broker accepts only one process-bound request for the exact Router Manager read credential, fails closed on PID/capability/identity mismatch, and passes development and packaged Windows acceptance using disposable vault/data roots.
- DevKit-managed Manager + Router start and shutdown in dependency order.
- An external Manager is never stopped by DevKit.
- Unknown Router process ownership and port conflicts fail closed.
- Graceful Router shutdown closes MCP sessions and audit resources before process exit.
- Development and packaged Windows x64 lifecycle smoke tests pass. Cross-platform support is not implied by this acceptance.

## Consequences

- ADR-0004 remains authoritative for the Tool Router data-plane boundary; this ADR only authorizes DevKit process supervision under the constraints above.
- The current Tool Router remains Windows-first for DevKit-managed lifecycle. Other platforms require their own process-control and packaging acceptance.
- The Windows x64 W0-09 development and packaged sidecar acceptance passed on 2026-12-06 with disposable KeePassXC and Manager data. Full Windows reboot acceptance remains a separate operational-readiness gate; broader live Aggregator → Tool Router → Worker execution remains separate.
