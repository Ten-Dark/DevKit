# DevKit CLI

The DevKit CLI is the supported terminal entry point for diagnostics, Runtime-state inspection, MCPWorkers storage validation, logs and project verification.

## Requirements

- Windows is the currently supported platform for MCPWorkers process diagnostics.
- Node.js must satisfy the repository engine range: >=22.23.0 <23.
- Run commands from the DevKit repository root.

## Quick start

```powershell
npm run cli -- help
npm run cli -- doctor
npm run cli -- workspace
npm run cli -- processes
npm run cli -- mcpworkers status
npm run cli -- logs --lines 100
```

All commands support `--json` where a structured result is useful. Use `--user-data <path>` when DevKit was started with a non-default Electron userData directory.

## MCPWorkers

### Status and validation

```powershell
npm run cli -- mcpworkers status
npm run cli -- mcpworkers validate-storage "C:\Users\<user>\Projects\MCPWorkers\.mcpworkers"
```

The status command reports:
- Manager API reachability on 127.0.0.1:43127;
- persisted DevKit Runtime process record and live PID observation;
- development sidecar entrypoint presence;
- configured MCPWorkers data root and whether the expected registry file exists.

The CLI does not read or modify MCPWorkers private Registry files. Storage validation checks only the selected directory and the expected registry file's presence/type.

### Manager lifecycle

Manager lifecycle remains owned by DevKit Runtime because startup includes process identity tracking, the shutdown named pipe, readiness probes and the isolated credential broker. Do not start `manager.mjs` directly or bypass Runtime.

Use the Services page's **Connect / Launch Manager** and **Shutdown DevKit-owned** actions. The CLI's `mcpworkers start` and `mcpworkers stop` commands currently print this supported workflow; they do not execute lifecycle operations. Direct CLI lifecycle control will be considered only through a shared Runtime host rather than a second, competing process owner.

## Verification

```powershell
npm run cli -- test
npm run cli -- test --filter src/renderer/components/sidebar.test.tsx
npm run cli -- check
npm run cli -- build
npm run cli -- e2e
```

Diagnostics are read-only. The CLI never edits Runtime ownership registries, terminates managed processes, changes Worker Instances, modifies Manager configuration or accesses KeePassXC secrets.
