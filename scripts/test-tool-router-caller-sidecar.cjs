const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const repositoryRoot = path.resolve(__dirname, '..');
const packaged = process.argv.includes('--packaged');
const resourceRoot = packaged
  ? path.join(repositoryRoot, 'dist', 'win-unpacked', 'resources')
  : path.join(repositoryRoot, 'dist-electron');
const routerDirectory = path.join(resourceRoot, 'mcpworkers-tool-router');
const entryPath = path.join(routerDirectory, 'main.js');
const electronExecutable = packaged
  ? path.join(repositoryRoot, 'dist', 'win-unpacked', 'Dev Toolbox.exe')
  : path.join(repositoryRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
const executablePath = fsSync.existsSync(electronExecutable) ? electronExecutable : process.execPath;

function run(dataRoot, args) {
  const result = spawnSync(executablePath, [entryPath, ...args], {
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
      MCPWORKERS_DATA_ROOT: dataRoot,
    },
  });
  if (result.error || result.status !== 0) {
    throw new Error('Tool Router caller sidecar command failed: ' +
      args.slice(0, 2).join(' ') + ': ' + (result.stderr || result.error?.message || 'unknown error'));
  }
  return JSON.parse(result.stdout);
}

async function main() {
  const entryStat = await fs.lstat(entryPath);
  if (!entryStat.isFile() || entryStat.isSymbolicLink()) {
    throw new Error('Tool Router caller sidecar is missing or unsafe.');
  }

  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-tool-router-sidecar-'));
  const dataRoot = path.join(temporaryRoot, 'mcpworkers-data');
  const callerId = 'devkit-sidecar-test-' + randomUUID();
  try {
    await fs.mkdir(dataRoot);
    const created = run(dataRoot, [
      'caller',
      'create',
      '--id',
      callerId,
      '--tools',
      'fixture-worker__read',
    ]);
    if (created.callerId !== callerId || typeof created.token !== 'string'
      || !/^mcpwtr_[A-Za-z0-9_-]{43}$/.test(created.token)
      || JSON.stringify(created.allowedTools) !== JSON.stringify(['fixture-worker__read'])) {
      throw new Error('Tool Router caller sidecar returned an invalid create result.');
    }

    const storePath = path.join(dataRoot, 'tool-router', 'callers.json');
    const persisted = await fs.readFile(storePath, 'utf8');
    if (persisted.includes(created.token)) {
      throw new Error('Tool Router caller sidecar persisted the issued token in plaintext.');
    }

    const listed = run(dataRoot, ['caller', 'list']);
    if (!listed.callers?.some(caller => caller.callerId === callerId && !caller.revokedAt)) {
      throw new Error('Tool Router caller sidecar did not list the newly created caller.');
    }

    const revoked = run(dataRoot, ['caller', 'revoke', callerId]);
    if (revoked.caller?.callerId !== callerId || typeof revoked.caller.revokedAt !== 'string') {
      throw new Error('Tool Router caller sidecar did not confirm revocation.');
    }

    process.stdout.write('Tool Router ' + (packaged ? 'packaged' : 'development') +
      ' caller create/list/revoke passed; token is not persisted in plaintext.' + String.fromCharCode(10));
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + String.fromCharCode(10));
  process.exitCode = 1;
});
