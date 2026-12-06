import { spawn, spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createMcpWorkersToolRouterUnlockBroker } from '../dist-electron/main/integrations/mcpworkers-tool-router-unlock-broker.js'

const repositoryRoot = path.resolve(import.meta.dirname, '..')
const packaged = process.argv.includes('--packaged')
const resourceRoot = packaged
  ? path.join(repositoryRoot, 'dist', 'win-unpacked', 'resources')
  : path.join(repositoryRoot, 'dist-electron')
const routerDirectory = path.join(resourceRoot, 'mcpworkers-tool-router')
const managerEntry = path.join(resourceRoot, 'mcpworkers-manager', 'manager.mjs')
const routerEntry = path.join(routerDirectory, 'service.mjs')
const managerRuntimeDirectory = path.join(resourceRoot, 'mcpworkers-worker-manager-runtime')
const electronExecutable = packaged
  ? path.join(repositoryRoot, 'dist', 'win-unpacked', 'Dev Toolbox.exe')
  : path.join(repositoryRoot, 'node_modules', 'electron', 'dist', 'electron.exe')
const executablePath = existsSync(electronExecutable) ? electronExecutable : process.execPath
const unlockHelperPath = packaged
  ? path.join(resourceRoot, 'native', 'DevKit.ToolRouterUnlockBroker.exe')
  : path.join(repositoryRoot, 'resources', 'native', 'DevKit.ToolRouterUnlockBroker.exe')
const pipePrefix = '\\\\.\\pipe\\'
const keepassCliPath = process.env.KEEPASSXC_CLI_PATH
  ?? [
    'D:\\programs\\KeePass\\keepassxc-cli.exe',
    path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'KeePassXC', 'keepassxc-cli.exe'),
  ].find(candidate => existsSync(candidate))

function timeout(ms, message) {
  return new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    timer.unref()
  })
}

function waitForExit(child, timeoutMs = 10_000) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode })
  }
  return Promise.race([
    new Promise(resolve => {
      child.once('exit', (code, signal) => resolve({ code, signal }))
    }),
    timeout(timeoutMs, 'Disposable sidecar did not exit within the expected timeout.'),
  ])
}

async function stopOwnedChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  child.kill()
  await waitForExit(child, 5_000)
}

async function createShutdownPipeServer(pipePath) {
  const server = net.createServer()
  let socket
  let resolveReady
  let rejectReady
  let readySettled = false
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })

  server.on('connection', candidate => {
    if (socket) {
      candidate.destroy()
      return
    }
    socket = candidate
    socket.setEncoding('utf8')
    let buffer = ''
    socket.on('data', chunk => {
      buffer += chunk
      if (!readySettled && buffer.includes('READY' + String.fromCharCode(10))) {
        readySettled = true
        resolveReady()
      }
    })
    socket.once('error', error => {
      if (!readySettled) {
        readySettled = true
        rejectReady(error)
      }
    })
  })
  server.once('error', error => {
    if (!readySettled) {
      readySettled = true
      rejectReady(error)
    }
  })
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
    server.listen(pipePath)
  })

  return {
    ready,
    sendShutdown() {
      if (!socket || socket.destroyed) throw new Error('Disposable sidecar did not connect its shutdown pipe.')
      socket.write('shutdown' + String.fromCharCode(10))
      socket.end()
    },
    async close() {
      socket?.destroy()
      await new Promise(resolve => {
        if (!server.listening) return resolve()
        server.close(() => resolve())
      })
    },
  }
}

function runKeePassCli(cliPath, args, input) {
  const result = spawnSync(cliPath, args, {
    input,
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
  })
  if (result.error || result.status !== 0) {
    throw new Error('Disposable KeePassXC fixture setup failed (exit ' + result.status + ').')
  }
  return result.stdout
}

function createBaseEnvironment() {
  return {
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    PATH: process.env.PATH,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    ELECTRON_RUN_AS_NODE: '1',
  }
}

async function startManager(dataRoot) {
  const pipePath = pipePrefix + 'devkit-mcpworkers-' + randomUUID()
  const pipe = await createShutdownPipeServer(pipePath)
  const child = spawn(executablePath, [managerEntry, 'serve', '--port', '0'], {
    cwd: path.dirname(managerEntry),
    env: {
      ...createBaseEnvironment(),
      MCPWORKERS_DATA_ROOT: dataRoot,
      MCPWORKERS_DAEMON_LOCK_PORT: '0',
      DEVKIT_MCPWORKERS_SHUTDOWN_PIPE: pipePath,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let stdout = ''
  let stderr = ''
  let resolveAddress
  const addressPromise = new Promise(resolve => { resolveAddress = resolve })
  child.stdout?.setEncoding('utf8').on('data', chunk => {
    stdout += chunk
    const match = /MCPWorkers daemon listening on http:\/\/127\.0\.0\.1:(\d+)/u.exec(stdout)
    if (match) resolveAddress('http://127.0.0.1:' + match[1])
  })
  child.stderr?.setEncoding('utf8').on('data', chunk => { stderr += chunk })
  const exitBeforeReady = new Promise((_, reject) => {
    child.once('error', reject)
    child.once('exit', code => reject(new Error('Disposable Manager exited before readiness (' + code + ').')))
  })
  try {
    const [address] = await Promise.race([
      Promise.all([addressPromise, pipe.ready]),
      exitBeforeReady,
      timeout(25_000, 'Disposable Manager did not become ready.'),
    ])
    const health = await fetch(address + '/v1/health', { signal: AbortSignal.timeout(3_000) })
    if (!health.ok) throw new Error('Disposable Manager health endpoint returned HTTP ' + health.status + '.')
    const body = await health.json()
    if (body.ok !== true || body.service !== 'mcpworkers' || body.apiVersion !== 1) {
      throw new Error('Disposable Manager health response did not match API v1.')
    }
    if (stdout.includes('fixture-only-vault-password') || stderr.includes('fixture-only-vault-password')) {
      throw new Error('Disposable Manager diagnostics unexpectedly contained the vault password.')
    }
    return { child, pipe, address, get stdout() { return stdout }, get stderr() { return stderr } }
  } catch (error) {
    await stopOwnedChild(child)
    await pipe.close()
    throw error
  }
}

async function startRouter(dataRoot, managerAddress, promptForPassword) {
  const pipePath = pipePrefix + 'devkit-mcpworkers-tool-router-' + randomUUID()
  const pipe = await createShutdownPipeServer(pipePath)
  const broker = await createMcpWorkersToolRouterUnlockBroker({
    helperPath: unlockHelperPath,
    promptForPassword,
  })
  const child = spawn(executablePath, [routerEntry, 'serve'], {
    cwd: routerDirectory,
    env: {
      ...createBaseEnvironment(),
      MCPWORKERS_DATA_ROOT: dataRoot,
      MCPWORKERS_API_URL: managerAddress,
      MCPWORKERS_TOOL_ROUTER_PORT: '0',
      MCPWORKERS_WORKER_MANAGER_RUNTIME_DIR: managerRuntimeDirectory,
      DEVKIT_MCPWORKERS_TOOL_ROUTER_SHUTDOWN_PIPE: pipePath,
      DEVKIT_MCPWORKERS_TOOL_ROUTER_UNLOCK_PIPE: broker.path,
      DEVKIT_MCPWORKERS_TOOL_ROUTER_UNLOCK_CAPABILITY: broker.capability,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let stdout = ''
  let stderr = ''
  let resolveAddress
  const addressPromise = new Promise(resolve => { resolveAddress = resolve })
  child.stdout?.setEncoding('utf8').on('data', chunk => {
    stdout += chunk
    const match = /MCPWorkers Tool Router listening on http:\/\/127\.0\.0\.1:(\d+)\/mcp/u.exec(stdout)
    if (match) resolveAddress('http://127.0.0.1:' + match[1])
  })
  child.stderr?.setEncoding('utf8').on('data', chunk => { stderr += chunk })
  const exitBeforeReady = new Promise((_, reject) => {
    child.once('error', reject)
    child.once('exit', code => reject(new Error('Disposable Tool Router exited before readiness (' + code + ').')))
  })

  try {
    if (!child.pid) throw new Error('Disposable Tool Router process did not expose a PID.')
    await broker.bindRouterPid(child.pid)
    const [address] = await Promise.race([
      Promise.all([addressPromise, pipe.ready]),
      exitBeforeReady,
      timeout(25_000, 'Disposable Tool Router did not become ready.'),
    ])
    const health = await fetch(address + '/healthz', { signal: AbortSignal.timeout(3_000) })
    if (!health.ok) throw new Error('Disposable Tool Router health endpoint returned HTTP ' + health.status + '.')
    const body = await health.json()
    if (body.ok !== true || body.service !== 'mcpworkers-tool-router') {
      throw new Error('Disposable Tool Router health response did not match the service contract.')
    }
    if (stdout.includes('fixture-only-vault-password') || stdout.includes('fixture-only-router-manager-token')
      || stderr.includes('fixture-only-vault-password') || stderr.includes('fixture-only-router-manager-token')) {
      throw new Error('Disposable Tool Router diagnostics unexpectedly contained a fixture credential.')
    }
    return { child, pipe, broker, address, get stdout() { return stdout }, get stderr() { return stderr } }
  } catch (error) {
    await stopOwnedChild(child)
    await broker.close()
    await pipe.close()
    throw error
  }
}

async function main() {
  if (process.platform !== 'win32') {
    throw new Error('Tool Router KeePassXC unlock handoff acceptance requires Windows.')
  }
  if (!keepassCliPath || !existsSync(keepassCliPath)) {
    throw new Error('KeePassXC CLI is required for the disposable vault acceptance test.')
  }
  const workerManagerSourceDist = path.resolve(repositoryRoot, '..', 'MCPWorkers', 'platform', 'worker-manager', 'dist')

  const requiredPaths = [
    managerEntry,
    routerEntry,
    path.join(managerRuntimeDirectory, 'dist', 'external-clients.js'),
    path.join(managerRuntimeDirectory, 'dist', 'secrets', 'manager.js'),
    path.join(managerRuntimeDirectory, 'dist', 'paths.js'),
    path.join(workerManagerSourceDist, 'external-clients.js'),
    path.join(workerManagerSourceDist, 'secrets', 'reference-store.js'),
    unlockHelperPath,
    executablePath,
  ]
  for (const requiredPath of requiredPaths) {
    if (!existsSync(requiredPath)) throw new Error('Required sidecar acceptance artifact is missing: ' + path.basename(requiredPath))
  }

  const { ExternalClientStore } = await import(pathToFileURL(path.join(workerManagerSourceDist, 'external-clients.js')).href)

  const { SecretReferenceStore } = await import(pathToFileURL(path.join(workerManagerSourceDist, 'secrets', 'reference-store.js')).href)
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'devkit-tool-router-unlock-e2e-'))
  let manager
  let router
  try {
    await mkdir(path.join(dataRoot, 'registry'), { recursive: true })
    await mkdir(path.join(dataRoot, 'secrets'), { recursive: true })
    await writeFile(path.join(dataRoot, 'registry', 'registry.json'), JSON.stringify({
      schemaVersion: 1,
      definitions: [],
      instances: [],
    }), 'utf8')

    const databasePath = path.join(dataRoot, 'fixture.kdbx')
    const vaultPassword = 'fixture-only-vault-password'
    const routerToken = randomBytes(32).toString('hex')
    const newline = String.fromCharCode(10)
    runKeePassCli(keepassCliPath, ['db-create', '-p', databasePath], vaultPassword + newline + vaultPassword + newline)
    runKeePassCli(keepassCliPath, ['add', '-p', databasePath, 'ToolRouterRead'], vaultPassword + newline + routerToken + newline)
    await writeFile(path.join(dataRoot, 'secrets', 'keepassxc.json'), JSON.stringify({
      databasePath,
      cliPath: keepassCliPath,
    }), 'utf8')

    const clients = new ExternalClientStore(dataRoot)
    await clients.register({
      id: 'tool-router-read',
      label: 'Disposable Tool Router read fixture',
      scopes: ['workers.read'],
      secretRef: 'ToolRouterRead',
    }, routerToken)
    const references = new SecretReferenceStore(dataRoot)
    await references.set({
      workerId: 'mcpworkers-manager',
      credentialId: 'tool-router-manager-read',
      provider: 'keepassxc',
      reference: 'ToolRouterRead',
    })

    manager = await startManager(dataRoot)
    let promptCount = 0
    const promptForPassword = async () => {
      promptCount += 1
      return vaultPassword
    }

    router = await startRouter(dataRoot, manager.address, promptForPassword)
    if (promptCount !== 1) throw new Error('Tool Router did not request exactly one KeePassXC unlock password.')

    // Simulate an abrupt Router crash through the exact child-process handle owned by this test.
    await stopOwnedChild(router.child)
    await router.broker.close()
    await router.pipe.close()
    router = undefined

    router = await startRouter(dataRoot, manager.address, promptForPassword)
    if (promptCount !== 2) throw new Error('Router recovery did not request a fresh, one-time vault unlock.')
    router.pipe.sendShutdown()
    const routerExit = await waitForExit(router.child)
    if (routerExit.code !== 0 || routerExit.signal !== null) {
      throw new Error('Router graceful shutdown did not exit cleanly.')
    }
    await router.broker.close()
    await router.pipe.close()
    router = undefined

    // Verify Manager recovery against the same disposable Registry and client store.
    await stopOwnedChild(manager.child)
    await manager.pipe.close()
    manager = await startManager(dataRoot)
    manager.pipe.sendShutdown()
    const managerExit = await waitForExit(manager.child)
    if (managerExit.code !== 0 || managerExit.signal !== null) {
      throw new Error('Manager graceful shutdown did not exit cleanly.')
    }
    await manager.pipe.close()
    manager = undefined

    process.stdout.write('Tool Router unlock handoff E2E passed (' + (packaged ? 'packaged' : 'development')
      + '): disposable KeePassXC unlock, PID-bound pipe, Manager-before-Router readiness, Router crash/restart, and graceful shutdown.' + String.fromCharCode(10))
  } finally {
    if (router) {
      await stopOwnedChild(router.child)
      await router.broker.close()
      await router.pipe.close()
    }
    if (manager) {
      await stopOwnedChild(manager.child)
      await manager.pipe.close()
    }
    await rm(dataRoot, { recursive: true, force: true })
  }
}

main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : 'Tool Router unlock handoff acceptance failed.') + String.fromCharCode(10))
  process.exitCode = 1
})
