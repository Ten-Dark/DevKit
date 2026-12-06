import fs from 'node:fs/promises'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const repositoryRoot = path.resolve(import.meta.dirname, '..')
const useKeePassXC = process.argv.includes('--keepassxc')
const managerRoot = path.resolve(
  process.env.MCPWORKERS_REPO?.trim() || path.join(repositoryRoot, '..', 'MCPWorkers'),
)
const managerDist = path.join(managerRoot, 'platform', 'worker-manager', 'dist')
const devkitDist = path.join(repositoryRoot, 'dist-electron', 'main')

async function importModule(filePath) {
  return import(pathToFileURL(filePath).href)
}

async function requireFile(filePath, label) {
  const stat = await fs.lstat(filePath)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(label + ' is missing or unsafe.')
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function findKeePassCliPath() {
  return process.env.KEEPASSXC_CLI_PATH?.trim() || [
    'D:\\programs\\KeePass\\keepassxc-cli.exe',
    path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'KeePassXC', 'keepassxc-cli.exe'),
  ].find(candidate => {
    try { return existsSync(candidate) } catch { return false }
  })
}

function runKeePassCli(cliPath, args, input) {
  const inputBuffer = Buffer.from(input, 'utf8')
  try {
    const result = spawnSync(cliPath, args, {
      input: inputBuffer,
      encoding: 'utf8',
      timeout: 15_000,
      windowsHide: true,
    })
    if (result.error || result.status !== 0) {
      throw new Error('Disposable KeePassXC fixture setup failed (exit ' + String(result.status) + ').')
    }
    return result.stdout
  } finally {
    inputBuffer.fill(0)
  }
}

function expectStatusError(operation, expectedStatus, label) {
  return operation().then(
    () => { throw new Error(label + ' unexpectedly succeeded.') },
    error => {
      if (error?.status !== expectedStatus) {
        throw new Error(label + ' returned HTTP ' + String(error?.status ?? 'unknown') +
          '; expected HTTP ' + expectedStatus + '.')
      }
    },
  )
}

async function main() {
  await requireFile(path.join(managerDist, 'api', 'server.js'), 'MCPWorkers API server')
  await requireFile(path.join(managerDist, 'external-clients.js'), 'MCPWorkers external-client store')
  await requireFile(path.join(devkitDist, 'integrations', 'mcpworkers-client.js'), 'DevKit MCPWorkers client')

  const [
    { startApiServer },
    { ExternalClientStore },
    { RegistryStore },
    { AdapterRegistry },
    { WorkerDefinitionSchema, WorkerInstanceSchema },
    { McpWorkersClient, MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS },
    { KeePassXCProvider },
  ] = await Promise.all([
    importModule(path.join(managerDist, 'api', 'server.js')),
    importModule(path.join(managerDist, 'external-clients.js')),
    importModule(path.join(managerDist, 'registry-store.js')),
    importModule(path.join(managerDist, 'adapters', 'registry.js')),
    importModule(path.join(managerDist, 'contracts.js')),
    importModule(path.join(devkitDist, 'integrations', 'mcpworkers-client.js')),
    importModule(path.join(devkitDist, 'secrets', 'keepassxc-provider.js')),
  ])

  const dataRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-dsb11-manager-'))
  const rootToken = randomBytes(32).toString('hex')
  const instanceId = 'f36a3f7e-2c31-4e76-8b4e-0a6a7dfab10a'
  const createdAt = new Date().toISOString()
  const externalClients = new ExternalClientStore(dataRoot)
  const registry = new RegistryStore(path.join(dataRoot, 'registry', 'registry.json'))
  const calls = []
  let workerState = 'stopped'
  let api
  let devkitClient
  let readOnlyClient
  let keepassxcProvider

  const inspect = async () => ({
    installed: true,
    version: '1.0.0',
    runtimeState: workerState,
    pid: workerState === 'running' ? 43210 : null,
    checkedAt: new Date().toISOString(),
  })
  const adapter = {
    definitionId: 'dsb11-fixture-worker',
    supportedOperations: ['inspect', 'start', 'stop', 'restart', 'reload', 'healthCheck'],
    inspect,
    async healthCheck() {
      return {
        state: workerState === 'running' ? 'healthy' : 'unhealthy',
        checkedAt: new Date().toISOString(),
        latencyMs: 1,
        checks: [],
        capabilities: [],
      }
    },
    async start() {
      calls.push('start')
      workerState = 'running'
      return inspect()
    },
    async stop() {
      calls.push('stop')
      workerState = 'stopped'
      return inspect()
    },
    async restart() {
      calls.push('restart')
      workerState = 'running'
      return inspect()
    },
  }

  const clients = {
    router: {
      id: 'tool-router-read',
      label: 'Tool Router read-only',
      scopes: ['workers.read'],
      secretRef: 'Dev Secrets / MCPWorkers / Tool Router Read',
      token: randomBytes(32).toString('hex'),
    },
    devkit: {
      id: 'devkit',
      label: 'DevKit Worker management',
      scopes: ['workers.read', 'workers.health', 'workers.lifecycle'],
      secretRef: MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS.workerManagement,
      token: randomBytes(32).toString('hex'),
    },
    readonly: {
      id: 'devkit-readonly',
      label: 'DevKit read-only fixture',
      scopes: ['workers.read'],
      secretRef: 'Dev Secrets / MCPWorkers / DevKit ReadOnly',
      token: randomBytes(32).toString('hex'),
    },
  }

  const tokenByReference = new Map()
  for (const client of Object.values(clients)) {
    await externalClients.register({
      id: client.id,
      label: client.label,
      scopes: client.scopes,
      secretRef: client.secretRef,
    }, client.token)
    if (!useKeePassXC || client.id !== 'devkit') tokenByReference.set(client.secretRef, client.token)
  }

  const definition = WorkerDefinitionSchema.parse({
    id: 'dsb11-fixture-worker',
    name: 'DSB-11 Disposable Worker',
    definitionVersion: '1.0.0',
    contractVersion: '^1.0.0',
    workerVersion: '1.0.0',
    source: { type: 'local-directory', path: dataRoot },
    platforms: [process.platform + '-' + process.arch],
    multiInstance: false,
  })
  const instance = WorkerInstanceSchema.parse({
    instanceId,
    definitionId: definition.id,
    installedVersion: '1.0.0',
    enabled: true,
    installRoot: dataRoot,
    configRef: null,
    role: 'none',
    priority: 100,
    runtimeState: 'stopped',
    healthState: 'unknown',
    verifiedCapabilities: [],
    capabilityOverrides: [],
    createdAt,
    updatedAt: createdAt,
    lastStartedAt: null,
    lastHealthCheckAt: null,
    lastUpdateAt: null,
    lastError: null,
    metadata: {},
  })

  try {
    const databasePath = path.join(dataRoot, 'fixture.kdbx')
    if (useKeePassXC) {
      const cliPath = findKeePassCliPath()
      assert(cliPath, 'KeePassXC CLI was not found. Set KEEPASSXC_CLI_PATH to run the real KeePassXC acceptance.')
      const cliStat = await fs.lstat(cliPath).catch(() => null)
      assert(cliStat?.isFile() && !cliStat.isSymbolicLink(), 'KeePassXC CLI path is missing or unsafe.')
      const vaultPassword = 'fixture-only-devkit-master-password'
      const newline = String.fromCharCode(10)
      const entryPath = clients.devkit.secretRef.split('/').map(part => part.trim()).filter(Boolean).join('/')
      runKeePassCli(cliPath, ['db-create', '-p', databasePath], vaultPassword + newline + vaultPassword + newline)
      let groupPath = ''
      for (const part of entryPath.split('/').slice(0, -1)) {
        groupPath = groupPath ? groupPath + '/' + part : part
        runKeePassCli(cliPath, ['mkdir', databasePath, groupPath], vaultPassword + newline)
      }
      runKeePassCli(cliPath, ['add', '-p', databasePath, entryPath], vaultPassword + newline + clients.devkit.token + newline)
      keepassxcProvider = new KeePassXCProvider({ cliPath })
      keepassxcProvider.unlockSession(vaultPassword)
    }

    await registry.register(definition, instance)
    const adapters = new AdapterRegistry()
    adapters.register(adapter)
    api = await startApiServer(registry, rootToken, adapters, 0, 1_000, undefined, externalClients)
    const baseUrl = api.addresses[0]

    const resolvedReferences = []
    const secretProviders = {
      async resolve(secretReference) {
        resolvedReferences.push(secretReference.reference.entryPath)
        if (useKeePassXC && secretReference.reference.entryPath === clients.devkit.secretRef) {
          const value = await keepassxcProvider.resolveSecret(secretReference.reference)
          if (value !== clients.devkit.token) throw new Error('KeePassXC returned an unexpected DevKit client token.')
          return value
        }
        const value = tokenByReference.get(secretReference.reference.entryPath)
        if (!value) throw new Error('Disposable Secret Provider reference was not found.')
        return value
      },
      clearSession() { keepassxcProvider?.clearSession() },
    }
    const secretStore = {
      encrypt(value) {
        return Buffer.from(value, 'utf8').toString('base64')
      },
      decrypt(value) {
        return Buffer.from(value, 'base64').toString('utf8')
      },
    }

    const makeReference = entryPath => ({
      providerId: 'keepassxc',
      reference: { databasePath, entryPath, attribute: 'Password' },
    })
    const makeClient = (storeName, expectedSecretEntryPath) => new McpWorkersClient({
      baseUrl,
      secretProviders,
      secretStore,
      storePath: path.join(dataRoot, 'devkit', storeName + '.json'),
      expectedSecretEntryPath,
    })

    devkitClient = makeClient('mcpworkers-connection', MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS.workerManagement)
    readOnlyClient = makeClient('mcpworkers-readonly-connection', clients.readonly.secretRef)

    let routerReferenceRejected = false
    try {
      await devkitClient.connect(makeReference(clients.router.secretRef))
    } catch (error) {
      routerReferenceRejected = error instanceof Error && error.message.includes('dedicated KeePassXC entry')
    }
    assert(routerReferenceRejected, 'DevKit accepted the Tool Router KeePassXC reference.')
    assert(!resolvedReferences.includes(clients.router.secretRef), 'DevKit attempted to resolve the Tool Router reference.')

    const connectedStatus = await devkitClient.connect(makeReference(clients.devkit.secretRef))
    assert(!JSON.stringify(connectedStatus).includes(clients.devkit.token), 'DevKit connection status exposed the raw token.')
    await readOnlyClient.connect(makeReference(clients.readonly.secretRef))

    assert(clients.devkit.token !== clients.router.token, 'DevKit reused the Tool Router token.')
    assert(clients.devkit.secretRef !== clients.router.secretRef, 'DevKit reused the Tool Router KeePassXC reference.')
    assert(JSON.stringify(clients.devkit.scopes) === JSON.stringify(['workers.read', 'workers.health', 'workers.lifecycle']),
      'DevKit client scopes do not match the approved read/health/lifecycle boundary.')
    assert(!clients.devkit.scopes.includes('workers.credentials')
      && !clients.devkit.scopes.includes('workers.packages.provision'),
      'DevKit Worker-management client has unrelated credential or package scopes.')

    const devkitConnectionFile = await fs.readFile(path.join(dataRoot, 'devkit', 'mcpworkers-connection.json'), 'utf8')
    assert(!devkitConnectionFile.includes(clients.devkit.token) && !devkitConnectionFile.includes(rootToken),
      'DevKit connection settings contain a raw external-client or root token.')
    const externalClientFile = await fs.readFile(path.join(dataRoot, 'auth', 'external-clients.json'), 'utf8')
    for (const client of Object.values(clients)) {
      assert(!externalClientFile.includes(client.token), 'Manager persisted a raw external-client token.')
    }
    const listedClients = await externalClients.list()
    const devkitRecord = listedClients.find(client => client.id === 'devkit')
    assert(JSON.stringify(devkitRecord?.scopes) === JSON.stringify(['workers.read', 'workers.health', 'workers.lifecycle']),
      'Manager did not persist the dedicated DevKit client scopes.')

    const connectedState = await devkitClient.getConnectionStatus()
    assert(connectedState.state === 'connected' && !JSON.stringify(connectedState).includes(clients.devkit.token),
      'DevKit connection status exposed a token or did not remain authenticated.')
    await expectStatusError(() => devkitClient.getInstanceCredentials(instanceId), 403, 'DevKit credential scope')

    const snapshot = await devkitClient.getSnapshot()
    assert(!JSON.stringify(snapshot).includes(clients.devkit.token), 'DevKit snapshot exposed the raw token.')
    assert(snapshot.definitions.some(item => item.id === definition.id), 'DevKit could not read the disposable Definition.')
    assert(snapshot.instances.some(item => item.instanceId === instanceId), 'DevKit could not read the disposable Instance.')

    const started = await devkitClient.lifecycle(instanceId, 'start')
    assert(started.inspection.runtimeState === 'running', 'DevKit lifecycle start did not start the disposable Worker.')
    const health = await devkitClient.checkInstanceHealth(instanceId)
    assert(health.state === 'healthy', 'DevKit health check did not reach the disposable Worker.')

    await readOnlyClient.getSnapshot()
    await expectStatusError(() => readOnlyClient.checkInstanceHealth(instanceId), 403, 'Read-only client health check')
    await expectStatusError(() => readOnlyClient.lifecycle(instanceId, 'stop'), 403, 'Read-only client lifecycle')
    assert(workerState === 'running' && JSON.stringify(calls) === JSON.stringify(['start']),
      'Insufficient-scope requests changed the disposable Worker.')

    const routerHeaders = { Authorization: 'Bearer ' + clients.router.token }
    const routerRead = await fetch(baseUrl + '/v1/definitions', { headers: routerHeaders })
    assert(routerRead.status === 200, 'The independent Tool Router read-only client was not usable.')

    await externalClients.revoke('devkit')
    const revokedStatus = await devkitClient.getConnectionStatus()
    assert(revokedStatus.state === 'unauthorized', 'Revoked DevKit client did not report unauthorized status.')
    await expectStatusError(() => devkitClient.getSnapshot(), 401, 'Revoked DevKit registry read')
    await expectStatusError(() => devkitClient.checkInstanceHealth(instanceId), 401, 'Revoked DevKit health check')
    await expectStatusError(() => devkitClient.lifecycle(instanceId, 'stop'), 401, 'Revoked DevKit lifecycle')
    await expectStatusError(() => devkitClient.getInstanceCredentials(instanceId), 401, 'Revoked DevKit credential access')
    const managerReadAfterRevoke = await fetch(baseUrl + '/v1/instances', {
      headers: { Authorization: 'Bearer ' + rootToken },
    })
    assert(managerReadAfterRevoke.status === 200, 'Manager root could not inspect the disposable Instance after revocation.')
    const persistedInstances = await managerReadAfterRevoke.json()
    assert(persistedInstances.instances.find(item => item.instanceId === instanceId)?.runtimeState === 'running',
      'Revoking the DevKit client changed the disposable Worker runtime state.')
    assert(workerState === 'running' && JSON.stringify(calls) === JSON.stringify(['start']),
      'Revoking the DevKit client invoked a Worker lifecycle operation.')

    const routerReadAfterRevoke = await fetch(baseUrl + '/v1/definitions', { headers: routerHeaders })
    assert(routerReadAfterRevoke.status === 200, 'Revoking the DevKit client affected the separate Tool Router client.')

    process.stdout.write('DSB-11 disposable Manager acceptance passed: separate DevKit identity, dedicated KeePassXC reference, read/health/lifecycle scopes, insufficient-scope denial, immediate revocation, and no Worker mutation on revoke.' + (useKeePassXC ? ' Real KeePassXC CLI resolution was exercised.' : '') + String.fromCharCode(10))
  } finally {
    await devkitClient?.disconnect().catch(() => undefined)
    await readOnlyClient?.disconnect().catch(() => undefined)
    await keepassxcProvider?.dispose().catch(() => undefined)
    await api?.close().catch(() => undefined)
    await fs.rm(dataRoot, { recursive: true, force: true })
  }
}

main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + String.fromCharCode(10))
  process.exitCode = 1
})
