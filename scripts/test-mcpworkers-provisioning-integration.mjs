import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { register } from 'node:module'

const devKitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
register(pathToFileURL(path.join(devKitRoot, 'scripts', 'electron-test-loader.mjs')).href, import.meta.url)
if (!process.env.MCPWORKERS_REPO) {
  throw new Error('MCPWORKERS_REPO must point to the exact compatible MCPWorkers checkout.')
}
const managerRoot = path.resolve(process.env.MCPWORKERS_REPO)
const managerSource = path.join(managerRoot, 'platform', 'worker-manager', 'src')
const managerApiSource = await readFile(path.join(managerSource, 'api', 'server.ts'), 'utf8')
if (!managerApiSource.includes('/v1/package-provisioning/operations')) {
  throw new Error('Selected MCPWorkers checkout does not implement Package Provisioning API v1.')
}
await readFile(path.join(managerSource, 'registry-store.ts'), 'utf8')
await readFile(path.join(managerSource, 'external-clients.ts'), 'utf8')

const [
  { McpWorkersClient },
  { startApiServer },
  { RegistryStore },
  { ExternalClientStore },
  { AdapterRegistry },
  { WorkerDefinitionSchema },
] = await Promise.all([
  import(pathToFileURL(path.join(devKitRoot, 'src', 'main', 'integrations', 'mcpworkers-client.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'api', 'server.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'registry-store.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'external-clients.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'adapters', 'registry.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'contracts.ts')).href),
])

const root = await mkdtemp(path.join(os.tmpdir(), 'devkit-mcpworkers-provisioning-e2e-'))
const rootToken = 'e'.repeat(64)
const target = { os: process.platform, arch: process.arch }
const manifestSha256 = 'a'.repeat(64)
const archiveSha256 = 'b'.repeat(64)
const commitSha = 'c'.repeat(40)
const definition = WorkerDefinitionSchema.parse({
  id: 'devkit-e2e-worker',
  name: 'DevKit Provisioning E2E Worker',
  definitionVersion: '1.0.0',
  contractVersion: '^1.0.0',
  source: { type: 'github-release', repository: 'fixture/devkit-e2e-worker', tagPrefix: 'fixture-v' },
  platforms: [target.os + '-' + target.arch],
  capabilities: ['mcp.tools'],
  permissions: ['network.loopback'],
})
const manifest = {
  schemaVersion: 1,
  workerId: definition.id,
  version: '1.2.3',
  workerContractVersion: '1',
  releaseTag: 'fixture-v1.2.3',
  source: { type: 'github-release', repository: 'fixture/devkit-e2e-worker' },
  build: { commitSha, builtAt: new Date().toISOString() },
  target,
  runtime: { node: { minVersion: '20.0.0', maxExclusive: '30.0.0' } },
  entrypoints: { main: 'dist/index.js' },
  archive: { fileName: 'devkit-e2e-worker-1.2.3.zip', format: 'zip', size: 10, sha256: archiveSha256 },
  files: [{ path: 'dist/index.js', size: 1, sha256: 'd'.repeat(64) }],
}

let api
let client
let clientToken
let installCalls = 0

try {
  const registry = new RegistryStore(path.join(root, 'registry', 'registry.json'))
  await registry.createDefinition(definition)

  const clients = new ExternalClientStore(root)
  const provisionClient = await clients.create({
    id: 'devkit-e2e-provision',
    label: 'DevKit provisioning E2E',
    scopes: ['workers.read', 'workers.packages.provision'],
  })
  clientToken = provisionClient.token
  assert.match(clientToken, /^[a-f0-9]{64}$/i)

  const releaseInstaller = {
    inspectFromGitHubRelease: async () => manifest,
    installFromGitHubRelease: async () => {
      throw new Error('Legacy root installer must not be used by the provisioning API.')
    },
    inspectFromGitHubReleaseWithIdentity: async (_definition, tag) => {
      assert.equal(tag, manifest.releaseTag)
      return { manifest, manifestSha256 }
    },
    installFromGitHubReleaseExpected: async (_definition, tag, packagesRoot, expected) => {
      installCalls += 1
      assert.equal(tag, manifest.releaseTag)
      assert.match(expected.transactionId, /^[0-9a-f-]{36}$/i)
      return {
        workerId: definition.id,
        version: manifest.version,
        installRoot: path.join(packagesRoot, definition.id, manifest.version),
        fileCount: manifest.files.length,
        totalBytes: manifest.files.reduce((sum, file) => sum + file.size, 0),
        commitSha,
      }
    },
  }

  const adapters = new AdapterRegistry()
  adapters.register({
    definitionId: definition.id,
    supportedOperations: ['inspect'],
    inspect: async () => ({ installed: false, version: null, runtimeState: 'not-installed', pid: null, checkedAt: new Date().toISOString() }),
    healthCheck: async () => ({ state: 'unknown', checkedAt: new Date().toISOString(), latencyMs: 0, checks: [], capabilities: [] }),
  })

  api = await startApiServer(
    registry,
    rootToken,
    adapters,
    0,
    5_000,
    releaseInstaller,
    clients,
  )
  const baseUrl = api.addresses.find((address) => address.startsWith('http://127.0.0.1:'))
  assert.ok(baseUrl, 'Manager must bind to an ephemeral IPv4 loopback port')

  const secretProviders = {
    resolve: async (reference) => {
      assert.equal(reference.providerId, 'keepassxc')
      assert.equal(reference.reference.entryPath, 'Dev Secrets / MCPWorkers / DevKit Package Provisioning')
      return clientToken
    },
    clearSession: () => undefined,
  }
  const secretStore = {
    encrypt: (value) => 'test-encrypted:' + Buffer.from(value).toString('base64'),
    decrypt: (value) => Buffer.from(value.slice('test-encrypted:'.length), 'base64').toString('utf8'),
  }
  client = new McpWorkersClient({
    baseUrl,
    timeoutMs: 2_500,
    secretProviders,
    storePath: path.join(root, 'devkit', 'mcpworkers-provisioning-connection.json'),
    secretStore,
  })

  const reference = {
    providerId: 'keepassxc',
    reference: {
      databasePath: path.join(root, 'test-vault.kdbx'),
      entryPath: 'Dev Secrets / MCPWorkers / DevKit Package Provisioning',
      attribute: 'Password',
    },
  }

  const connection = await client.connect(reference, 'test-only-unlock')
  assert.equal(connection.state, 'connected')

  const connectionFile = path.join(root, 'devkit', 'mcpworkers-provisioning-connection.json')
  const storedConnection = await readFile(connectionFile, 'utf8')
  assert.equal(storedConnection.includes(clientToken), false, 'DevKit must persist only the encrypted reference, never the token')

  const snapshot = await client.getSnapshot()
  assert.equal(snapshot.definitions.some((item) => item.id === definition.id), true)
  assert.deepEqual(snapshot.instances, [])

  const rootDenied = await fetch(baseUrl + '/v1/package-provisioning/operations', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + rootToken,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'devkit-root-denial-e2e-001',
    },
    body: JSON.stringify({
      contractVersion: '1',
      definitionId: definition.id,
      releaseTag: manifest.releaseTag,
      expected: { version: manifest.version },
      target,
    }),
  })
  assert.equal(rootDenied.status, 403, 'Manager root token must not authorize Package Provisioning')

  const preview = await client.preparePackageProvisioning({
    definitionId: definition.id,
    releaseTag: manifest.releaseTag,
    version: manifest.version,
    idempotencyKey: 'devkit-package-e2e-000001',
  })
  assert.equal(preview.state, 'awaiting-approval')
  assert.equal(preview.definitionId, definition.id)
  assert.equal(preview.releaseTag, manifest.releaseTag)
  assert.equal(preview.version, manifest.version)
  assert.equal(preview.manifestSha256, manifestSha256)
  assert.equal(preview.archiveSha256, archiveSha256)
  assert.equal('challenge' in preview, false)
  assert.equal('approval' in preview, false)

  const installed = await client.commitPreparedPackageProvisioning(preview.id)
  assert.equal(installed.state, 'installed')
  assert.equal(installed.result?.packageRef, definition.id + '@' + manifest.version)
  assert.equal(installCalls, 1)

  const status = await client.getPackageProvisioningOperation(preview.id)
  assert.equal(status.state, 'installed')
  assert.equal('installRoot' in (status.result ?? {}), false)

  const afterInstall = await client.getSnapshot()
  assert.deepEqual(afterInstall.instances, [], 'Package installation must not register or start a Worker Instance')

  const operationStore = await readFile(path.join(root, 'package-provisioning', 'operations.json'), 'utf8')
  assert.equal(operationStore.includes(clientToken), false)
  assert.equal(operationStore.includes(rootToken), false)

  process.stdout.write('DevKit McpWorkersClient ↔ isolated Manager API v1 Package Provisioning E2E passed: scoped auth, encrypted reference, preview, approval commit, installed result, no Instance side effects.\n')
} finally {
  if (client) await client.disconnect().catch(() => undefined)
  if (api) await api.close()
  await rm(root, { recursive: true, force: true })
}
