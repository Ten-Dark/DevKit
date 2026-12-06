# Tool Router KeePassXC Unlock Broker v1

**Status:** Acceptance passed for Windows x64 development and packaged sidecar operation — 2026-12-06; DevKit PR #45 and MCPWorkers PR #49 are open for integration.
**Scope:** DevKit-owned MCPWorkers Tool Router Runtime (W0-09).

## Purpose

The Tool Router needs the Manager's dedicated read-only external-client token to discover eligible Worker metadata. That token is stored as a KeePassXC entry and must remain inside the Tool Router process.

The broker provides a one-use path for the Router to request the KeePassXC database master password without transferring the Manager token to DevKit.

Credential identity is fixed:

- Worker ID: `mcpworkers-manager`
- Credential ID: `tool-router-manager-read`
- Manager external client: `tool-router-read`
- Scope: `workers.read`
- KeePassXC entry reference: `ToolRouterRead`

The raw Manager token is resolved by the Worker Manager Secret Provider and retained only at the Router credential-resolution boundary.

## Trust boundaries

1. DevKit Main Process starts the Manager and waits for authenticated API readiness.
2. DevKit starts its own Tool Router only after Manager readiness.
3. The Runtime requires a present, identity-verified Router process observation and binds the unlock broker to that exact PID.
4. DevKit creates a random session pipe in the `devkit-mcpworkers-tool-router-unlock-` namespace and a 256-bit one-use capability. Both are passed only to the Router process environment.
5. The Worker Manager secret module captures the transient pipe and capability values during initialization and immediately deletes them from `process.env`.
6. The Router requests an unlock only for the exact Worker/credential pair. The request includes its PID, request ID and capability.
7. A single-use .NET helper creates a current-user-only Windows named pipe, verifies the connecting OS PID with `GetNamedPipeClientProcessId`, and validates the expected PID, capability, request ID and exact credential identity.
8. DevKit obtains the vault password through a separate secure PowerShell console prompt. It sends the response to the helper through the helper's private stdin channel; the password is not placed in process arguments, ordinary environment configuration, logs, Renderer state or Manager API payloads. The prompt zeroes the SecureString BSTR and temporary byte arrays; the Node transport zeroes its decoded byte buffer after conversion.
9. The helper returns the password to the verified Router over the named pipe. Worker Manager passes it to `keepassxc-cli` through stdin and resolves only the configured KeePassXC entry.

## Security and lifecycle constraints

- The broker is one-use and accepts one request only.
- Pipe namespace, capability, request ID, exact PID and credential identity are validated.
- Frames and password length are bounded; readiness and response operations have timeouts.
- Invalid, cancelled, mismatched or unavailable requests fail closed.
- The broker never returns the Manager token to DevKit.
- The non-interactive KeePassXC path is restricted to `mcpworkers-manager / tool-router-manager-read`; other KeePassXC requests retain their existing interactive requirements.
- The existing DevKit LocalMCP Credential Broker remains separate and unchanged. Do not reuse this broker for LocalMCP upstream secrets, Worker endpoint credentials or DSB-11.
- Router shutdown, crash and failed startup close the broker helper. DevKit stops only processes it launched and can still verify it owns.
- The helper is published as a self-contained Windows x64 executable and packaged as `resources/native/DevKit.ToolRouterUnlockBroker.exe`; packaged resource validation requires its presence.

## Acceptance evidence — 2026-12-06

All focused acceptance used disposable KeePassXC databases, disposable Manager data roots and disposable child processes. No personal KeePassXC database, active Manager, Router, LocalMCP or LocalMCP-Tunnel runtime was modified.

- DevKit `npm run check`: 678 passed, 1 skipped.
- DevKit `npm run build`: passed, including sidecar packaging and Windows native postbuild tests.
- DevKit development Unlock Broker E2E: passed; disposable KeePassXC unlock, Manager-before-Router readiness, Router crash/restart with a fresh one-use handoff and graceful shutdown.
- DevKit packaged Unlock Broker E2E: passed with packaged Manager, Tool Router, runtime modules and native helper.
- Packaged Manager lifecycle and Tool Router caller/service sidecar tests: passed.
- ASAR/resource validation: passed; 7,135 ASAR files and packaged Unlock Broker helper verified.
- Worker Manager `npm run check`: passed.
- Worker Manager test suite: 391 passed, 1 expected protective skip, 0 failed.
- DevKit full packaged Playwright suite: 5/7 passed. Two environment-dependent checks remain outside this acceptance: one expected an unavailable Manager but observed the already-running external Manager; the other requires an explicitly supplied isolated `MCPWORKERS_REPO` path. The external Manager was not stopped or reconfigured.
- No GitHub Actions/CI was run.

## Remaining operational work

- Full Windows reboot acceptance for the Manager/Router startup chain remains open.
- DSB-11 remains separate and uses its own DevKit external-client identity, scopes and KeePassXC reference.
- W0-09 does not imply live Aggregator → Tool Router → Worker execution acceptance.
