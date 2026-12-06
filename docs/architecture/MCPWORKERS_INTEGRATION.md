# MCPWorkers Integration — DevKit Stage 2

**Status:** Stage 2 MCPWorkers API v1 integration and Runtime lifecycle acceptance are complete on Windows 11 x64. MP-05 package provisioning passed isolated Manager API, real Worker release and packaged DevKit approval-flow acceptance. The base implementations were merged through MCPWorkers PR #16 (`f604fab`) and DevKit PR #25 (`e689bb9`) on 2026-12-02. Post-merge acceptance records and packaged approval tests were merged through MCPWorkers PR #17 and DevKit PR #27 on 2026-12-02. The packaged acceptance exercises the packaged Main Process, actual `McpWorkersClient` and production IPC handlers with a test-only Secret Provider, disposable Manager data root and actual Manager `PackageInstaller`; it does not unlock or access a real KeePassXC database. The real `Ten-Dark/MCPWorkers` release `localmcp-v0.3.10` was independently resolved, downloaded and installed into a disposable directory. The existing authenticated client, KeePassXC scoped-client-token resolution, Definition/Instance discovery, health checks and explicit Worker lifecycle controls remain unchanged. The Runtime supervisor attaches to a healthy external Manager or launches a configured sidecar, waits for API and shutdown-pipe readiness, and gracefully shuts down only a Manager launched by the current DevKit session. The sidecar uses Electron's embedded Node runtime; no global Node installation is needed. Development, packaged and NSIS-installed existing-data-root E2E for Stage 2 pass. Direct LocalMCP/Tunnel lifecycle controls have been retired. Stage 2 was integrated into main on 2026-11-28 via fast-forward. DSB-11 DevKit external-client scope, revocation and no-Worker-mutation acceptance passed against a disposable Manager API and Worker fixture. On 2026-12-06, a second acceptance path also resolved the dedicated DevKit token through a real KeePassXC CLI using a disposable database; DevKit PR #45 carries the repeatable test, and integration remains pending.
**Target:** DevKit Stage 2 — Unified Workspace MVP.
**Related project:** `C:\Users\Sondr\Projects\MCPWorkers`
**Contract:** MCPWorkers Public API v1 and Worker Contract v1.
**Last source review:** 2026-12-03.

## 1. Decision

MCPWorkers is the single management integration for the active LocalMCP and LocalMCP-Tunnel Worker Instances.

Chat2Agent is not part of the active DevKit/MCPWorkers integration set. Its Worker Instance and Definition were unregistered; its installed package, runtime configuration and local project were removed on 2026-11-28. The Chat2Agent source subtree in the MCPWorkers repository is retained as source history, not an installed or registered service. DevKit integrates as an independent API client; MCPWorkers remains independently usable and owns Worker Instance management. DevKit Runtime separately owns the lifecycle of the MCPWorkers Manager process only when DevKit launched it.

DevKit must not maintain three parallel direct lifecycle integrations as the long-term architecture.

## 2. Ownership boundary

- MCPWorkers owns Worker Definitions, Worker Instances, Registry persistence, package installations, worker configuration, worker lifecycle, health observations, activation journals and failover decisions.
- DevKit owns workspace UI, user-facing consent, connection diagnostics and presentation of sanitized API results.
- DevKit MUST use the documented versioned `/v1` API. It MUST NOT read or write MCPWorkers Registry files, edit worker installation/configuration files, or launch/terminate worker processes directly.
- Worker Instance lifecycle operations are explicit user actions through API v1. DevKit Runtime may start/attach the Manager as a workspace dependency, but Manager startup must not start Worker Instances. No automatic worker start, package activation, recovery, failover or lifecycle replay is introduced by DevKit.
- Existing LocalMCP and LocalMCP-Tunnel installations remain untouched during integration development. No live cutover or migration is implied.

## 3. API and security contrac

- Default API endpoint: `http://127.0.0.1:43127`.
- `GET /v1/health` is the only unauthenticated liveness endpoint.
- Authenticated calls use a separately revocable scoped client token, not the Manager root token.
- Calls originate from DevKit's trusted Electron Main Process only.
- Manager rejects requests carrying `Origin` or `Cookie`; browser-originated requests are unsupported.
- The client token never enters Renderer state, preload return values, browser storage, logs, command-line arguments, worker configuration or diagnostics.
- DevKit does not read the private DPAPI token file or MCPWorkers Registry/auth files.
- API calls use loopback-only HTTP, reject redirects, use bounded timeouts, validate response shapes and sanitize errors.
- Manager/API liveness, authenticated client status and per-Instance health are separate states.

### 3.1 Client credential provisioning

MCPWorkers implements a named external client registry with hash-only token storage, route scopes and independent revocation. Provision the DevKit client from an interactive MCPWorkers Manager terminal:

```powershell
npm --prefix platform/worker-manager run start -- client create --id devkit --label DevKit --secret-ref "Dev Secrets / MCPWorkers / DevKit" --scopes workers.read,workers.health,workers.lifecycle
```

The Manager generates the client token directly in KeePassXC and returns only non-secret metadata. It stores only the token hash. Manage/revoke with:

```powershell
npm --prefix platform/worker-manager run start -- client list
npm --prefix platform/worker-manager run start -- client revoke devkit
```

DevKit resolves the entry using its KeePassXC Secret Provider. On explicit Connect/Unlock, the master password is entered in a separate visible PowerShell secure-string prompt; it never enters Renderer state or preload IPC. The Main Process passes it to KeePassXC CLI through stdin and uses it only for the unlock attempt. DevKit stores only an OS-encrypted KeePassXC reference and keeps the resolved client token in Main Process memory while unlocked. After application restart, the user unlocks again.

### 3.2 Granted scopes

- `workers.read`: Definition/Instance list and detail.
- `workers.health`: explicit per-Instance health checks.
- `workers.lifecycle`: explicit start/stop/restart.
- `workers.credentials`: read or replace only one Worker's per-Instance secret-reference mapping through `GET/PUT /v1/instances/{instanceId}/credentials`. It does not expose secret values, global credential references, generic Worker configuration writes or Manager root access.

The existing devkit client remains scoped to read, health and lifecycle. The optional credential workflow uses a separate devkit-credentials client with only workers.read and workers.credentials. MP-05 package provisioning uses a third independent devkit-package-provisioning client with only workers.read and workers.packages.provision. These scopes are not added to the existing clients. Package provisioning installs a verified immutable package only; it does not register, configure, activate or start a Worker Instance.

### 3.3 Worker credential resolution

The optional upstream MCP credential workflow is limited to LocalMCP server environment variables. DevKit stores only KeePassXC entry references in the per-Instance mapping; the API never accepts or returns secret values.

Provision a separate scoped client from the same Manager data root:

```powershell
npm --prefix platform/worker-manager run start -- client create --id devkit-credentials --label "DevKit credential setup" --secret-ref "Dev Secrets / MCPWorkers / DevKit Credential Setup" --scopes workers.read,workers.credentials
```

The Manager creates or reuses the 64-character token in the exact KeePassXC entry. In DevKit, keep the main connection bound to the existing `DevKit` entry; connect `DevKit Credential Setup` only in the dedicated credential-client panel. The two connections are persisted independently (`mcpworkers-connection.json` and `mcpworkers-credentials-connection.json`). Credential reads/assignments use only the latter; normal read/health/lifecycle operations continue through `devkit`. Do not disconnect or replace the main client to provision the credential client.

Credential values are resolved only when DevKit launched and still owns the Manager process. DevKit starts a session-scoped Windows named-pipe broker with a random capability. The Manager helper authenticates the actual pipe client PID, and DevKit independently verifies the Manager process identity before resolving an entry through KeePassXC in the Main Process. Only the LocalMCP upstream MCP-server credential target is accepted. Secret values travel over the local broker directly into the Worker start environment; they are not sent through API v1, persisted in Worker configuration, exposed to the Renderer or written to logs. Updated mappings take effect on the next Manager-controlled start or restart.

An externally attached Manager is non-owning and cannot use DevKit's session broker. The UI therefore allows inspection but disables assignment writes for that Manager. The current native broker helper is Windows x64-only and is bundled self-contained in the installer; building from source requires the .NET 10 SDK.

### 3.4 Package provisioning (MP-05)

**Status:** Packaged approval-flow acceptance passed. The base implementation is merged through PR #25; the post-merge E2E test and acceptance documentation are in follow-up PR #27. The packaged Windows E2E starts a disposable Manager API/data root, injects a test-only Secret Provider into the packaged Main Process, then exercises the actual `McpWorkersClient`, production `registerMcpWorkersHandlers`, approval preview, controlled native-dialog confirmation and real Manager `PackageInstaller`. The fixture release uses a synthetic ZIP; the test verifies the installed file, manifest/archive identities, encrypted KeePassXC-reference persistence without token persistence, operation durability after Manager API restart and absence of Worker Instance side effects. A separate real-release acceptance resolved and installed `Ten-Dark/MCPWorkers@localmcp-v0.3.10` through the production GitHub resolver and actual PackageInstaller (3,701 files; 17,722,614 unpacked bytes). The real manifest/archive bytes were also exercised through the scoped Manager API provisioning flow; the full inventory and entrypoint hashes passed, the operation remained `installed` after Manager API restart, and no Worker Instance was registered. The official upstream `daodao97/localmcp@v0.3.9` has no assets; the MCPWorkers monorepo bundle is the supported source. No generic tool-execution route is added to the Manager control plane.

Provision the dedicated client from the same Manager data root:

```powershell
npm --prefix platform/worker-manager run start -- client create --id devkit-package-provisioning --label "DevKit package provisioning" --secret-ref "Dev Secrets / MCPWorkers / DevKit Package Provisioning" --scopes workers.read,workers.packages.provision
```

The Manager generates the token directly into the named KeePassXC entry and stores only its token hash. DevKit persists an OS-encrypted KeePassXC reference in the independent mcpworkers-provisioning-connection.json store. It never uses the Manager root token or the main devkit / devkit-credentials connections for package provisioning.

The Main Process performs Prepare and retains the one-time approval material. The Renderer receives an immutable preview containing the exact Definition, release tag, version, target, manifest/archive hashes, capabilities, permissions and expiry, but never receives the approval challenge. Commit is available only after a native Main Process confirmation. Cancellation, missing/expired approval material or a disconnected client must not commit an installation. Cancelling a preview discards its pending approval material; Commit consumes the approval before network I/O so concurrent requests cannot reuse it. If the Commit response is lost or invalid, DevKit discards the approval and queries the Manager operation status instead of retrying automatically.

The resulting operation installs a verified package only. It must not automatically register an Instance, assign credentials, configure, activate, start, stop or restart a Worker. These remain separate Manager-owned workflows with their own explicit contracts and approvals.

### 3.5 DevKit external-client identity and DSB-11 acceptance

The DevKit Worker-management connection uses the dedicated Manager external client ID `devkit` with exactly `workers.read`, `workers.health` and `workers.lifecycle`. Its KeePassXC entry is fixed to `Dev Secrets / MCPWorkers / DevKit`. DevKit Main Process enforces this expected entry path when connecting and when loading a persisted connection; a different entry, including the Tool Router's `Tool Router Read` entry, is rejected before the Secret Provider resolves a token.

The other external clients remain separate:

- `tool-router-read`: exactly `workers.read`, entry `Dev Secrets / MCPWorkers / Tool Router Read`
- `devkit-credentials`: `workers.read` and `workers.credentials`, entry `Dev Secrets / MCPWorkers / DevKit Credential Setup`
- `devkit-package-provisioning`: `workers.read` and `workers.packages.provision`, entry `Dev Secrets / MCPWorkers / DevKit Package Provisioning`

The three DevKit connections use independent encrypted-reference stores and exact expected KeePassXC entry paths. MCPWorkers ExternalClientStore enforces unique secret references across client records. The DevKit Worker-management client does not receive `workers.credentials` or package-provisioning scope.

**DSB-11 disposable acceptance:** run `npm run test:mcpworkers-devkit-client` from DevKit after building DevKit TypeScript and the sibling MCPWorkers Worker Manager dist. This fixture uses an in-memory Secret Provider. For real KeePassXC acceptance, run `npm run test:mcpworkers-devkit-client:keepassxc` with `KEEPASSXC_CLI_PATH` pointing to the local CLI. The latter creates a disposable KeePassXC database, adds the dedicated `Dev Secrets / MCPWorkers / DevKit` entry using stdin (not command-line arguments), and resolves the DevKit token through the actual `KeePassXCProvider`/CLI. Both tests start the actual Manager API in-process on a temporary data root, register a disposable Worker Definition/Instance with a fixture adapter, and provision separate external-client records. They verify authenticated Definition/Instance reads, explicit Worker health and lifecycle through the actual API, denial of health/lifecycle/credential access to a read-only client, immediate 401 after DevKit client revocation, and that revocation does not invoke Worker lifecycle or change its runtime state. They also verify distinct Tool Router/DevKit tokens and references, dedicated-reference enforcement, and that raw tokens are absent from DevKit connection settings, Manager client storage, connection status and snapshot results. No production Manager, Worker Instance, Manager root token or personal KeePassXC vault is used. The existing API liveness endpoint remains unauthenticated by design and is not treated as proof of an authenticated DevKit connection.

DSB-11 remains distinct from W0-09: the DevKit management client uses its own `devkit` identity, limited scopes and KeePassXC entry; it does not reuse the Router-owned `tool-router-read` client or Unlock Broker. The LocalMCP-only DevKit credential broker remains unchanged.

## 4. Implemented Stage 2 integration

1. Connection state: unavailable, API reachable, configured/locked, connected, unauthorized, insufficient scope, incompatible API and request error.
2. Read-only Definition/Instance discovery.
3. Per-Instance runtime state, health state, enabled state, role, priority and verified capabilities.
4. Explicit on-demand health checks.
5. Explicit start/stop/restart controls with confirmation and Manager-owned execution.
6. Clear distinction between desired configuration (`enabled`) and observed runtime state (`runtimeState`).
7. Bounded requests, sanitized errors and no token-bearing diagnostics.
8. Worker Instance lifecycle remains explicit; Manager startup and shutdown are coordinated by DevKit Runtime under the ownership policy below.

MCPWorkers remains authoritative for package installation, configuration, activation, recovery and failover. DevKit's MP-05 workflow invokes only the narrow Package Provisioning v1 contract described in section 3.4; it does not take ownership of the package store or Worker lifecycle.

## 4.1 DevKit Runtime ownership of the Manager

- Register MCPWorkers Manager as a DevKit-managed workspace component with a declared health endpoint, startup timeout, readiness check, dependencies and shutdown policy.
- At application startup, probe the configured loopback endpoint and attach to a compatible healthy Manager as externally owned; do not claim process ownership. Startup observation must not launch a managed sidecar implicitly.
- If no compatible Manager is running, keep the Manager unavailable and expose the explicit Services action, Connect / Launch Manager. Only that user action may launch the configured sidecar; Runtime then verifies process-tree ownership, the API readiness probe and the shutdown-pipe handshake before reporting it as managed.
- When the workspace stops, DevKit gracefully stops the Manager only if this Runtime session launched and owns it. If the Manager was already running externally, leave it running.
- `ProcessObservation.identityVerified` and lifecycle ownership are separate. A healthy external Manager is represented as `state: present`, `identityVerified: false`, `ownership: external`; the Runtime may report it healthy after the HTTP readiness probe, while both the adapter and UI continue to forbid stop/unregister actions.
- If Manager startup fails, report a degraded/unavailable workspace dependency with actionable diagnostics; do not silently fall back to direct LocalMCP/Tunnel lifecycle control.
- Manager startup does not automatically start Worker Instances. Worker start/stop/restart remains an explicit, separately confirmed API v1 action.
- DevKit builds the Manager CLI into dist-electron/mcpworkers-manager/manager.mjs from the MCPWorkers source checkout and includes it as resources/mcpworkers-manager/manager.mjs in the installer. The build script validates the DevKit shutdown/data-root contract and the Package Provisioning v1 API/scope before bundling; an incompatible checkout fails the build instead of silently producing a stale sidecar. Set MCPWORKERS_REPO to the intended checkout when the compatible MCPWorkers branch is not yet the sibling source. At runtime, DevKit launches the bundle through its own Electron executable with ELECTRON_RUN_AS_NODE=1; it does not depend on global Node or a manually opened terminal.
- The Manager data root is passed through the non-secret `MCPWORKERS_DATA_ROOT` environment setting. Development defaults to the existing sibling `MCPWorkers/.mcpworkers` directory. Packaged builds use the existing data root selected through Services; DevKit persists only that path in `mcpworkers-manager-runtime.json` under its own user-data directory. `DEVKIT_MCPWORKERS_DATA_ROOT` remains an optional deployment override. The selected root must already contain a regular `registry/registry.json`; the Manager may provision its own DPAPI-protected daemon token under that root if one does not exist. DevKit does not create a new data-root directory or migrate existing data.
- DevKit creates a random per-session Windows named pipe and passes its path to the Manager as `DEVKIT_MCPWORKERS_SHUTDOWN_PIPE`. The Manager sends a readiness handshake and listens for a shutdown request. Runtime waits for graceful exit, then uses its verified process handle for bounded fallback termination only if necessary. The pipe path is transient and is not a credential.
- When the Manager is launched and owned by the current DevKit session, Runtime may also create a separate session-scoped credential broker pipe and random capability. It passes only those transient values to the Manager process, then binds the broker to the verified Manager PID after readiness. The broker is closed on failed startup, Manager shutdown or Runtime disposal. External Manager attachment never creates or claims a credential broker.

## 4.2 Tool Router v1 — separate MCP data plane

MCPWorkers Tool Router v1 was accepted in MCPWorkers PR #31 (merge commit `5501fe65039e394400d991acfff204261ed4f9e4`). It is a standalone process under `platform/tool-router`, not a Manager API route and not an embedded Manager component.

- The Manager remains the control plane. Tool Router reads Definition/Instance metadata through a dedicated external Manager client scoped to `workers.read`; it does not ask Manager to relay MCP messages.
- Tool Router connects directly to explicitly declared, eligible, authenticated loopback Worker MCP HTTP endpoints. It does not start, stop, restart, install, activate or configure Worker Instances.
- Tool Router exposes Streamable HTTP at its loopback `/mcp` endpoint, unauthenticated loopback process readiness at `/healthz`, and authenticated caller-scoped Worker availability at `/health/workers`. These signals are distinct: a healthy Router process does not imply that any Worker is available.
- Manager client credentials, Tool Router caller tokens and Worker endpoint bearer credentials are independent trust boundaries. The Manager read identity must have exactly `workers.read` and an explicit KeePassXC Secret Provider reference. Caller tokens have explicit tool allowlists; a Manager API token does not authorize MCP tool calls. Because the caller contract has no project/profile field, each project/profile receives a distinct caller identity and token.
- DevKit's profile-scoped caller provisioning/revocation, OS-backed encrypted caller-token storage and Main Process-to-Aggregator control-pipe delivery are implemented. The caller-admin CLI remains separate from the long-running Router service entrypoint.
- DevKit-managed Router process lifecycle is implemented and accepted for Windows x64 development and packaged sidecar operation (W0-09, 2026-12-06). DevKit starts its own Router only after a compatible Manager is ready, verifies the Router process identity before binding its shutdown and unlock channels, and stops only the Router process it launched and can still verify it owns. It never stops an external Manager or an unverified Router process.
- The headless KeePassXC unlock path uses a separate, one-use DevKit Tool Router Unlock Broker. It is restricted to `mcpworkers-manager / tool-router-manager-read`; the Manager token remains inside Router. The broker uses a current-user-only named pipe, OS-verified Router PID, random one-use capability with a 30-second expiry after Router PID binding, exact credential identity and bounded frames. The Worker Manager captures the transient pipe/capability environment values and removes them from `process.env`; DevKit obtains the vault password through a secure console prompt. This is not the LocalMCP upstream Credential Broker and must not be reused for Worker endpoint secrets or DSB-11. See [Tool Router Unlock Broker v1](TOOL_ROUTER_UNLOCK_BROKER-v1.md).
- W0-09 acceptance passed with disposable KeePassXC databases, Manager data roots and child processes in development and packaged sidecar E2E. Full Windows reboot acceptance remains a separate operational-readiness item.
- The current Router handles already-running HTTP Worker endpoints only. The separate [Manager-owned stdio transport proposal](MCPWORKERS_MCP_TRANSPORT_PROPOSAL.md) remains necessary for stdio-backed MCP servers such as CodeGraph.

For Services UX, show Tool Router as a separate data-plane service within the MCPWorkers platform, not as a Worker Instance and not as part of the Manager API. Keep Manager availability, Worker health and Router availability as distinct states.


## 5. Migration policy

- MCPWorkers is the sole management path for LocalMCP and LocalMCP-Tunnel Worker Instances. Direct DevKit lifecycle adapters have been retired after acceptance. The external Tunnel HTTP runtime remains independently managed; DevKit does not stop or claim ownership of it.
- Do not invoke old direct lifecycle scripts in parallel with MCPWorkers.
- Multi-AI Aggregator remains a separate launch-only integration.
- Local Folder and Obsidian remain DevKit Storage providers.
- Karakeep remains connection/authentication status only. DevKit must not list, search, preview, index, download or otherwise access bookmarks.
- Preserve all existing installations, configurations, running processes and user data. No migration or cutover without explicit approval.

## 6. Implementation status

Stage 2 remains implemented and technically accepted on Windows 11 x64. MP-05 base implementation is merged through PR #25; the post-merge packaged acceptance test and evidence were merged through PR #27 on 2026-12-02. The complete DevKit production build passes when pointed at the compatible MCPWorkers checkout. Windows native lifecycle/fault-injection and packaged Electron native-provider tests pass; the Manager sidecar startup/readiness/graceful-shutdown smoke test passes. The Windows unpacked/NSIS distribution was regenerated and all seven packaged Electron E2E tests pass, including the full packaged provisioning flow. That flow uses the packaged Main Process, actual `McpWorkersClient` and production IPC handlers, an injected test-only Secret Provider, a disposable Manager API/data root and the actual `PackageInstaller`; its fixture archive is synthetic. It verifies approval confirmation, sanitized preview, encrypted-reference persistence without token persistence, installed file inventory, durable operation state after Manager API restart and no Worker Instance side effects. Separately, the real `Ten-Dark/MCPWorkers@localmcp-v0.3.10` release passed production GitHub resolver/download/PackageInstaller acceptance: 3,701 files and 17,722,614 unpacked bytes. The full Vitest suite now reports 618 passed and one optional KeePassXC CLI test skipped across 60 files. No existing Manager, LocalMCP or LocalMCP-Tunnel runtime or user KeePassXC database was modified.

This document defines the integration contract and ownership behavior. It does not maintain a second copy of the test matrix or stage-level audit results.

## 7. Acceptance evidence and remaining gate

The [Stage 2 acceptance record](STAGE_2_UNIFIED_WORKSPACE.md) is the sole source for the complete validation evidence: unit/integration tests, development and packaged E2E, NSIS-installed Runtime E2E, live API acceptance, final audit and known limitations.

**Integration status:** Stage 2 was integrated into main on 2026-11-28. MP-05 base implementation was merged through PR #25 (`e689bb9`) on 2026-12-02. The post-merge packaged approval acceptance test and docs were merged through PR #27 on 2026-12-02.

## 8. Normative source documents

MCPWorkers repository:
- `docs/PROJECT-PLAN.md`
- `docs/integrations/DEVKIT_INTEGRATION.md`
- `docs/architecture/WORKER-CONTRACT-v1.md`
- `docs/architecture/WORKER-MANAGER-MVP.md`
- `docs/api/MCPWORKERS-API-v1.md`
- `docs/architecture/MANAGED-DATA-LAYOUT-v1.md`
- `docs/architecture/ACTIVATION-JOURNAL-v1.md`
- `docs/architecture/FAILOVER-POLICY-v1.md`

The API v1 contract is authoritative for DevKit integration. Internal Registry, token-file and adapter implementation details are not public integration contracts.
