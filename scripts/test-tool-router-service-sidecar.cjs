const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repositoryRoot = path.resolve(__dirname, '..');
const packaged = process.argv.includes('--packaged');
const lockedKeePassXC = process.argv.includes('--locked-keepassxc');
const resourceRoot = packaged
  ? path.join(repositoryRoot, 'dist', 'win-unpacked', 'resources')
  : path.join(repositoryRoot, 'dist-electron');
const routerDirectory = path.join(resourceRoot, 'mcpworkers-tool-router');
const serviceEntry = path.join(routerDirectory, 'service.mjs');
const managerRuntimeDirectory = path.join(resourceRoot, 'mcpworkers-worker-manager-runtime');
const electronExecutable = packaged
  ? path.join(repositoryRoot, 'dist', 'win-unpacked', 'Dev Toolbox.exe')
  : path.join(repositoryRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
const executablePath = fsSync.existsSync(electronExecutable) ? electronExecutable : process.execPath;

async function assertRegularFile(filePath, label) {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(label + ' is missing or unsafe.');
}

async function assertDirectory(directoryPath, label) {
  const stat = await fs.lstat(directoryPath);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(label + ' is missing or unsafe.');
}

async function main() {
  await assertRegularFile(serviceEntry, 'Tool Router service entrypoint');
  await assertRegularFile(path.join(routerDirectory, 'main.js'), 'Existing Tool Router caller CLI');
  await assertDirectory(managerRuntimeDirectory, 'Packaged Worker Manager runtime');
  await assertDirectory(path.join(managerRuntimeDirectory, 'dist'), 'Packaged Worker Manager dist');
  await assertRegularFile(path.join(managerRuntimeDirectory, 'dist', 'paths.js'), 'Worker Manager paths module');
  await assertRegularFile(path.join(managerRuntimeDirectory, 'dist', 'external-clients.js'), 'Worker Manager external client module');
  await assertRegularFile(path.join(managerRuntimeDirectory, 'dist', 'secrets', 'manager.js'), 'Worker Manager Secret Provider module');

  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-tool-router-service-'));
  try {
    if (lockedKeePassXC) {
      await fs.mkdir(path.join(temporaryRoot, 'auth'), { recursive: true });
      await fs.writeFile(path.join(temporaryRoot, 'auth', 'external-clients.json'), JSON.stringify({
        schemaVersion: 1,
        clients: [{
          id: 'tool-router-read',
          label: 'Disposable Tool Router read fixture',
          tokenHash: 'a'.repeat(64),
          scopes: ['workers.read'],
          secretRef: 'DevKit/MCPWorkers/ToolRouterRead',
          createdAt: new Date().toISOString(),
          revokedAt: null,
        }],
      }), 'utf8');
    }

    const result = spawnSync(executablePath, [serviceEntry, 'serve'], {
      cwd: routerDirectory,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
      env: {
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        PATH: process.env.PATH,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        ELECTRON_RUN_AS_NODE: '1',
        MCPWORKERS_DATA_ROOT: temporaryRoot,
        MCPWORKERS_API_URL: 'http://127.0.0.1:43127',
        MCPWORKERS_TOOL_ROUTER_PORT: '43128',
        MCPWORKERS_WORKER_MANAGER_RUNTIME_DIR: managerRuntimeDirectory,
      },
    });

    if (result.error || result.status === 0 || result.signal) {
      throw new Error('Tool Router service did not fail closed as expected: ' +
        (result.stderr || result.error?.message || 'unexpected process result'));
    }
    const output = (result.stdout || '') + (result.stderr || '');
    const expectedFailure = lockedKeePassXC
      ? 'Unlocking KeePassXC requires an interactive Worker Manager terminal'
      : 'Create an active Tool Router Manager client';
    if (!output.includes(expectedFailure) || output.includes('Tool Router listening on')) {
      throw new Error('Tool Router service did not reach the expected fail-closed guard: ' + output.slice(0, 2_000));
    }
    if (/[a-f0-9]{64}/i.test(output)) {
      throw new Error('Tool Router service diagnostic unexpectedly contains a credential-shaped value.');
    }

    process.stdout.write('Tool Router ' + (packaged ? 'packaged' : 'development') +
      ' service fail-closed smoke passed (' + (lockedKeePassXC ? 'locked KeePassXC' : 'missing Manager client') +
      ').' + String.fromCharCode(10));
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + String.fromCharCode(10));
  process.exitCode = 1;
});
