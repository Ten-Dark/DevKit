# Tool Router KeePassXC Unlock Handoff v1 — DevKit

**Status:** DevKit implementation is present in the W0-09 feature worktree. Unit tests, TypeScript checks and the Windows fake-Router helper integration test pass. Live acceptance with a disposable KeePassXC database and disposable Worker Manager remains pending.

## Scope

The DevKit-owned Tool Router is a headless child process. Its KeePassXC provider cannot prompt through an interactive terminal. DevKit may already hold a valid KeePassXC unlock session in its Main Process.

DevKit transfers only a one-time copy of the KeePassXC master password to the Tool Router. The Tool Router resolves its own Manager workers.read credential through its Secret Provider. The raw workers.read token never enters DevKit.

This helper is separate from DevKit.CredentialBroker.exe and does not widen the existing LocalMCP upstream credential broker.

## Security invariants

- The password remains in DevKit Main Process memory until the one-time transfer.
- The password is not placed in process arguments, environment variables, logs, persistent files or ordinary Manager APIs.
- The helper is a separate, short-lived, self-contained Windows executable: DevKit.ToolRouterUnlock.exe.
- The helper creates a random named pipe with current-user-only access and accepts one connection.
- The helper verifies the actual connecting process PID against the exact Tool Router PID returned by DevKit's process manager.
- The pipe locator is not a credential. It is passed through MCPWORKERS_TOOL_ROUTER_KEEPASSXC_UNLOCK_PIPE and removed from the Router's process.env before credential resolution.
- The payload is bounded to 1–4096 bytes; NUL, CR and LF are rejected.
- DevKit, helper and Router clear their transient password buffers. The helper exits after one transfer.
- Any failure is fail-closed. DevKit closes the helper and stops only the Router process it started, after ownership verification. An external Manager is not stopped or modified.

## Protocol

Pipe name:

~~~text
\\.\pipe\devkit-mcpworkers-tool-router-unlock-<32-hex-uuid>
~~~

Handshake and payload:

1. Tool Router sends ASCII DTRU1\n.
2. Helper verifies the actual named-pipe client PID.
3. Helper sends a four-byte little-endian payload length and then the password bytes.
4. Tool Router validates the frame and supplies the Buffer to the Manager KeePassXC provider.
5. The connection closes; helper and application buffers are cleared.

DevKit starts the helper with only the pipe locator and Router PID as arguments. The password is sent to helper stdin as a bounded binary frame. It is never a CLI argument or environment value.

## Runtime sequence

1. DevKit ensures KeePassXC is unlocked in Main Process.
2. Runtime creates the random pipe locator and passes it to the Router process environment.
3. Runtime starts the Router and obtains its PID from ProcessManager.
4. Runtime consumes the cached KeePassXC session into a one-time Buffer, clearing the cached copy.
5. DevKit launches DevKit.ToolRouterUnlock.exe with the pipe locator and exact Router PID.
6. Helper transfers the password only if the connecting PID matches.
7. Tool Router uses the password via KeePassXC CLI stdin to resolve the Manager workers.read reference.
8. Helper exits; DevKit and Router clear their password buffers. Router readiness and shutdown checks continue.

## Failure and ownership behavior

- Missing or expired DevKit unlock session: startup fails; no token fallback.
- Missing helper, invalid frame, wrong PID or timeout: startup fails closed.
- The helper is terminated on error and never becomes a managed long-running service.
- Router cleanup uses the existing Runtime ownership checks. DevKit must not stop or adopt a foreign Router.
- Manager lifecycle remains Manager-owned; DevKit stops Manager only when DevKit started it and can still verify ownership.

## Implementation map

- native/windows-tool-router-unlock/Program.cs: current-user-only named pipe, bounded frame, PID verification and zeroization.
- native/windows-tool-router-unlock/DevKit.ToolRouterUnlock.csproj: self-contained Windows x64 helper.
- src/main/integrations/mcpworkers-tool-router-unlock-handoff.ts: helper lifecycle, stdin frame, status handling and Buffer cleanup.
- src/main/integrations/mcpworkers-tool-router-runtime.ts: pipe injection, PID-bound handoff and owned-Router cleanup on failure.
- src/main/secrets/keepassxc-provider.ts: one-time consumption of the cached KeePassXC unlock session.
- package.json, build-mcpworkers-sidecar.cjs, pre-dist-validate.mjs and validate-asar.mjs: helper build, packaging and packaged-resource validation.
- scripts/test-tool-router-unlock-handoff.cjs: Windows fake-Router success, zeroization and wrong-PID rejection test.

## Verification and remaining acceptance

Verified locally:
- DevKit TypeScript and full check suite: 677 passed, 1 skipped.
- Windows helper integration: successful password transfer, DevKit buffer zeroization and rejection of a mismatched Router PID.
- MCPWorkers provider/pipe tests are recorded in the corresponding MCPWorkers handoff contract.
- No CI was run.

Still required:
- A new disposable KeePassXC database with a dummy password and dummy Manager token.
- A disposable Worker Manager data root and isolated API port.
- Real headless KeePassXC CLI resolution of the Manager workers.read reference through a DevKit-started Router.
- Startup failure, timeout, ownership-safe stop, packaged Windows start/stop and recovery checks.

Do not use the user's personal KeePassXC database or active LocalMCP/LocalMCP-Tunnel instances for this acceptance.
