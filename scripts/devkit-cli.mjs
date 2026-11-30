#!/usr/bin/env node
/**
 * DevKit operational CLI.
 * Read-only diagnostics and verification commands. Runtime lifecycle remains
 * owned by the Electron Runtime host; this CLI never mutates ownership state.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const VERSION = '1.0.0';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const json = args.includes('--json');
const userDataArg = valueAfter('--user-data');
const userData = path.resolve(userDataArg || process.env.DEVKIT_USER_DATA || path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'devkit'));
const workspace = path.join(userData, 'workspace');
const processStatePath = path.join(workspace, 'registry', 'process-instances.json');
const managerConfigPath = path.join(userData, 'mcpworkers-manager-runtime.json');
const defaultDataRoot = path.join(os.homedir(), 'Projects', 'MCPWorkers', '.mcpworkers');

function valueAfter(flag) { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; }
function output(value) { console.log(json ? JSON.stringify(value, null, 2) : value); }
function line(label, value) { console.log(label.padEnd(27) + String(value)); }
function help() {
  console.log(`DevKit CLI v${VERSION}

Usage: npm run cli -- <command> [options]

General
  help                         Show this help
  version                      Show CLI version
  doctor                       Run read-only environment and runtime diagnostics
  workspace                    Show resolved DevKit workspace paths
  processes                    Inspect persisted managed-process records
  logs [--lines N]              Tail DevKit Runtime event log

MCPWorkers
  mcpworkers status            Check API, process record, sidecar and data root
  mcpworkers validate-storage <path>
                               Validate an existing .mcpworkers data root
  mcpworkers start              Show the supported Manager launch workflow
  mcpworkers stop               Show the supported Manager shutdown workflow

Verification
  test [--filter PATTERN]       Run Vitest (optionally filtered)
  check                         Run lint, typecheck and unit tests
  build                         Build DevKit
  e2e                           Run development Playwright tests

Options
  --json                        Machine-readable output
  --user-data <path>            Override Electron userData directory
  --help                        Show command help

Safety
  Diagnostics are read-only. Lifecycle operations remain owned by DevKit Runtime;
  this CLI never edits Runtime registries or terminates managed processes.
`);
}
async function exists(p) { try { await fs.access(p); return true; } catch { return false; } }
async function readJson(p) { return JSON.parse(await fs.readFile(p, 'utf8')); }
async function portListening(port, host = '127.0.0.1') {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    const done = value => { socket.destroy(); resolve(value); };
    socket.setTimeout(800, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}
async function inspectPid(pid) {
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$p=Get-CimInstance Win32_Process -Filter "ProcessId = ${Number(pid)}"; if($p){$p | Select-Object ProcessId,Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress}`], { windowsHide: true, timeout: 5000 });
      return stdout.trim() ? JSON.parse(stdout.trim()) : null;
    } catch { return null; }
  }
  try { process.kill(Number(pid), 0); return { pid: Number(pid), name: 'process-present' }; } catch { return null; }
}
async function loadProcessState() {
  if (!await exists(processStatePath)) return { schemaVersion: 1, records: [] };
  const doc = await readJson(processStatePath);
  if (doc.schemaVersion !== 1 || !Array.isArray(doc.records)) throw new Error('Unsupported or invalid process registry schema.');
  return doc;
}
async function managerStatus() {
  const [doc, api, managerEntry, config] = await Promise.all([
    loadProcessState(), portListening(43127), exists(path.join(ROOT, 'dist-electron', 'mcpworkers-manager', 'manager.mjs')),
    exists(managerConfigPath) ? readJson(managerConfigPath) : Promise.resolve(null),
  ]);
  const record = doc.records.find(r => r.serviceId === 'mcpworkers-manager') || null;
  const pidInfo = record ? await inspectPid(record.pid) : null;
  const dataRoot = config?.dataRoot || defaultDataRoot;
  const registry = path.join(dataRoot, 'registry', 'registry.json');
  const storageValid = await exists(registry);
  return { api: { url: 'http://127.0.0.1:43127', listening: api }, process: record ? { ...record, pidPresent: Boolean(pidInfo), pidInfo } : null,
    managerEntry: path.join(ROOT, 'dist-electron', 'mcpworkers-manager', 'manager.mjs'), managerEntryExists: managerEntry,
    dataRoot, storageRegistry: registry, storageValid, processStatePath, managerConfigPath };
}
async function doctor() {
  const status = await managerStatus();
  const checks = [
    { name: 'Node.js', ok: Number(process.versions.node.split('.')[0]) === 22 && Number(process.versions.node.split('.')[1]) >= 23, detail: process.version + ' (required: >=22.23.0 <23)' },
    { name: 'Platform', ok: process.platform === 'win32', detail: process.platform },
    { name: 'DevKit project', ok: await exists(path.join(ROOT, 'package.json')), detail: ROOT },
    { name: 'Workspace registry', ok: await exists(path.dirname(processStatePath)), detail: path.dirname(processStatePath) },
    { name: 'MCPWorkers sidecar', ok: status.managerEntryExists, detail: status.managerEntry },
    { name: 'MCPWorkers storage', ok: status.storageValid, detail: status.storageRegistry },
    { name: 'Manager API', ok: status.api.listening, detail: status.api.url },
    { name: 'Recorded Manager PID', ok: !status.process || status.process.pidPresent, detail: status.process ? `${status.process.pid} (${status.process.pidPresent ? 'present' : 'absent'})` : 'no record' },
    { name: 'Process ownership state', ok: !status.process || status.process.state !== 'unknown', detail: status.process?.state || 'no record' },
  ];
  const result = { ok: checks.every(c => c.ok), checks, manager: status };
  if (json) output(result);
  else {
    console.log('DevKit Doctor\n');
    for (const c of checks) console.log(`${c.ok ? '[OK]  ' : '[FAIL]'} ${c.name.padEnd(27)} ${c.detail}`);
    console.log(`\nResult: ${result.ok ? 'healthy' : 'issues detected'}`);
  }
  return result.ok ? 0 : 1;
}
async function validateStorage(root) {
  const resolved = path.resolve(root);
  const registry = path.join(resolved, 'registry', 'registry.json');
  const stat = await fs.lstat(resolved).catch(() => null);
  const registryStat = await fs.lstat(registry).catch(() => null);
  const result = { path: resolved, exists: Boolean(stat?.isDirectory() && !stat.isSymbolicLink()), registry, registryExists: Boolean(registryStat?.isFile() && !registryStat.isSymbolicLink()) };
  result.valid = result.exists && result.registryExists;
  if (json) output(result);
  else { line('Directory', result.path); line('Directory safe', result.exists); line('Manager registry', result.registryExists ? 'present' : 'MISSING'); line('Result', result.valid ? 'VALID' : 'INVALID'); }
  return result.valid ? 0 : 2;
}
async function runScript(script, extra = []) {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error('Run script commands through `npm run cli -- ...` so the local npm runtime is available.');
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, [npmCli, 'run', script, ...(extra.length ? ['--', ...extra] : [])], { cwd: ROOT, stdio: 'inherit', shell: false });
  child.on('error', error => { console.error(`[DevKit CLI] ${error.message}`); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code ?? 1; });
}
async function main() {
  const [group, action] = args.filter(a => !a.startsWith('--'));
  if (!group || group === 'help' || args.includes('--help')) return help();
  if (group === 'version') return console.log(VERSION);
  if (group === 'workspace') return output({ userData, workspace, processStatePath, managerConfigPath });
  if (group === 'doctor') return process.exitCode = await doctor();
  if (group === 'processes') {
    const doc = await loadProcessState(); return output({ path: processStatePath, records: doc.records });
  }
  if (group === 'logs') {
    const logPath = path.join(workspace, 'events', 'runtime.jsonl');
    if (!await exists(logPath)) throw new Error(`Runtime log not found: ${logPath}`);
    const lines = (await fs.readFile(logPath, 'utf8')).trimEnd().split(/\r?\n/u);
    return console.log(lines.slice(-Math.max(1, Number(valueAfter('--lines') || 50))).join('\n'));
  }
  if (group === 'mcpworkers') {
    if (action === 'status') return output(await managerStatus());
    if (action === 'validate-storage') {
      const root = args.find((a, i) => i > args.indexOf(action) && !a.startsWith('--'));
      if (!root) throw new Error('Usage: mcpworkers validate-storage <path>');
      return process.exitCode = await validateStorage(root);
    }
    if (action === 'start' || action === 'stop') {
      console.log(`Open DevKit Services and use the Manager ${action === 'start' ? 'Connect / Launch' : 'Shutdown'} workflow. The CLI will not bypass Runtime process ownership.`);
      return;
    }
  }
  if (group === 'test') return runScript('test', valueAfter('--filter') ? [valueAfter('--filter')] : []);
  if (group === 'check') return runScript('check');
  if (group === 'build') return runScript('build');
  if (group === 'e2e') return runScript('test:e2e:dev');
  throw new Error(`Unknown command: ${group} ${action || ''}. Run "npm run cli -- help".`);
}
main().catch(error => { console.error(`[DevKit CLI] ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
