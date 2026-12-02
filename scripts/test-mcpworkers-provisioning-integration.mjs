import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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
  { PackageInstaller },
] = await Promise.all([
  import(pathToFileURL(path.join(devKitRoot, 'src', 'main', 'integrations', 'mcpworkers-client.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'api', 'server.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'registry-store.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'external-clients.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'adapters', 'registry.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'contracts.ts')).href),
  import(pathToFileURL(path.join(managerSource, 'package-installer.ts')).href),
])

function crc32(data) {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function makeZip(filePath, content) {
  const name = Buffer.from(filePath, 'utf8')
  const checksum = crc32(content)
  const localHeader = Buffer.alloc(30)
  localHeader.writeUInt32LE(0x04034b50, 0)
  localHeader.writeUInt16LE(20, 4)
  localHeader.writeUInt32LE(checksum, 14)
  localHeader.writeUInt32LE(content.length, 18)
  localHeader.writeUInt32LE(content.length, 22)
  localHeader.writeUInt16LE(name.length, 26)

  const centralHeader = Buffer.alloc(46)
  centralHeader.writeUInt32LE(0x02014b50, 0)
  centralHeader.writeUInt16LE(0x0314, 4)
  centralHeader.writeUInt16LE(20, 6)
  centralHeader.writeUInt32LE(checksum, 16)
  centralHeader.writeUInt32LE(content.length, 20)
  centralHeader.writeUInt32LE(content.length, 24)
  centralHeader.writeUInt16LE(name.length, 28)
  centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38)

  const centralDirectory = Buffer.concat([centralHeader, name])
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(centralDirectory.length, 12)
  end.writeUInt32LE(localHeader.length + name.length + content.length, 16)

  return Buffer.concat([localHeader, name, content, centralDirectory, end])
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function httpResponse(body, url = '', headers = {}) {
  const response = new Response(body, { status: 200, headers })
  Object.defineProperty(response, 'url', { value: url })
  return response
}

const root = await mkdtemp(path.join(os.tmpdir(), 'devkit-mcpworkers-provisioning-e2e-'))
const rootToken = 'e'.repeat(64)
const realReleaseDir = process.env.MCPWORKERS_REAL_RELEASE_DIR
let target
let commitSha
let entryContent
let archive
let archiveSha256
let definition
let manifest
let manifestBytes

if (realReleaseDir) {
  manifestBytes = await readFile(path.join(realReleaseDir, 'worker-release.json'))
  manifest = JSON.parse(manifestBytes.toString('utf8'))
  archive = await readFile(path.join(realReleaseDir, 'worker-localmcp-0.3.10-win32-x64.zip'))
  target = manifest.target
  commitSha = manifest.build.commitSha
  archiveSha256 = sha256(archive)
  assert.equal(sha256(manifestBytes), 'ea0d9b37a00ec47fcc9182040bd14ccdee26254fbd85fcabdbd1adb591972770')
  assert.equal(archiveSha256, '9e216c51af69bf3e2fbb05fb184c218c9dfc6e93485234ccc2a2abd45daf1cfb')
  assert.equal(manifest.releaseTag, 'localmcp-v0.3.10')
  assert.equal(manifest.source.repository, 'Ten-Dark/MCPWorkers')
  assert.equal(target.os, process.platform)
  assert.equal(target.arch, process.arch)
  definition = WorkerDefinitionSchema.parse({
    id: manifest.workerId,
    name: 'LocalMCP',
    definitionVersion: '1.0.0',
    contractVersion: '^1.0.0',
    source: { type: 'github-release', repository: manifest.source.repository, tagPrefix: 'localmcp-' },
    platforms: [target.os + '-' + target.arch],
    capabilities: ['mcp.tools'],
    permissions: [],
  })
} else {
  target = { os: process.platform, arch: process.arch }
  commitSha = 'c'.repeat(40)
  entryContent = Buffer.from('export const worker = "devkit-provisioning-e2e";\n')
  archive = makeZip('dist/index.js', entryContent)
  archiveSha256 = sha256(archive)
  definition = WorkerDefinitionSchema.parse({
    id: 'devkit-e2e-worker',
    name: 'DevKit Provisioning E2E Worker',
    definitionVersion: '1.0.0',
    contractVersion: '^1.0.0',
    source: { type: 'github-release', repository: 'fixture/devkit-e2e-worker', tagPrefix: 'fixture-v' },
    platforms: [target.os + '-' + target.arch],
    capabilities: ['mcp.tools'],
    permissions: ['network.loopback'],
  })
  manifest = {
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
    archive: {
      fileName: 'devkit-e2e-worker-1.2.3.zip',
      format: 'zip',
      size: archive.length,
      sha256: archiveSha256,
    },
    files: [{ path: 'dist/index.js', size: entryContent.length, sha256: sha256(entryContent) }],
  }
  manifestBytes = Buffer.from(JSON.stringify(manifest))
}
const manifestSha256 = sha256(manifestBytes)
const expectedFileCount = manifest.files.length
const expectedTotalBytes = manifest.files.reduce((total, file) => total + file.size, 0)
if (realReleaseDir) {
  assert.equal(expectedFileCount, 3701)
  assert.equal(expectedTotalBytes, 17722614)
}
const expectedEntrypointPath = manifest.entrypoints.main ?? manifest.entrypoints.agent ?? Object.values(manifest.entrypoints)[0]
const expectedEntrypoint = manifest.files.find((file) => file.path === expectedEntrypointPath)
assert.ok(expectedEntrypoint, 'Manifest main entrypoint must be present in its immutable inventory')
let api
let client
let clientToken
let installCalls = 0
const rootStorePath = path.join(root, 'devkit', 'mcpworkers-provisioning-connection.json')
const reference = {
  providerId: 'keepassxc',
  reference: {
    databasePath: path.join(root, 'test-vault.kdbx'),
    entryPath: 'Dev Secrets / MCPWorkers / DevKit Package Provisioning',
    attribute: 'Password',
  },
}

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

  const fetcher = async (input, init) => {
    const requestUrl = new URL(String(input))
    const url = requestUrl.toString()
    const authorization = new Headers(init?.headers).get('authorization')

    if (requestUrl.hostname === 'api.github.com') {
      assert.equal(authorization, 'Bearer test-github-token')
    } else if (requestUrl.hostname === 'release-assets.githubusercontent.com') {
      assert.equal(authorization, null)
    }

    if (requestUrl.pathname.includes('/releases/tags/')) {
      return httpResponse(JSON.stringify({
        tag_name: manifest.releaseTag,
        draft: false,
        prerelease: false,
        assets: [
          { name: 'worker-release.json', url: 'https://api.github.com/repos/fixture/devkit-e2e-worker/releases/assets/1', size: manifestBytes.length },
          { name: manifest.archive.fileName, url: 'https://api.github.com/repos/fixture/devkit-e2e-worker/releases/assets/2', size: archive.length },
        ],
      }), url)
    }
    if (requestUrl.pathname.includes('/git/ref/tags/')) {
      return httpResponse(JSON.stringify({ object: { type: 'commit', sha: commitSha } }), url)
    }
    if (requestUrl.pathname.endsWith('/releases/assets/1')) {
      return new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/worker-release.json' } })
    }
    if (requestUrl.hostname === 'release-assets.githubusercontent.com' && requestUrl.pathname.endsWith('/worker-release.json')) {
      return httpResponse(manifestBytes, url)
    }
    if (requestUrl.pathname.endsWith('/releases/assets/2')) {
      return new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/package.zip' } })
    }
    if (requestUrl.hostname === 'release-assets.githubusercontent.com' && requestUrl.pathname.endsWith('/package.zip')) {
      return httpResponse(new Uint8Array(archive), url, { 'content-length': String(archive.length) })
    }
    throw new Error('Unexpected fixture GitHub request: ' + url)
  }

  const secretResolver = {
    async getSecret(request) {
      assert.equal(request.workerId, definition.id)
      assert.equal(request.credentialId, 'github-release-token')
      assert.equal(request.requireExplicitSecretRef, true)
      return 'test-github-token'
    },
  }
  const packageInstaller = new PackageInstaller(secretResolver)
  const releaseInstaller = {
    inspectFromGitHubRelease: (...args) => packageInstaller.inspectFromGitHubRelease(...args, fetcher),
    inspectFromGitHubReleaseWithIdentity: (...args) => packageInstaller.inspectFromGitHubReleaseWithIdentity(...args, fetcher),
    installFromGitHubRelease: async () => {
      throw new Error('Legacy root installer must not be used by the provisioning API.')
    },
    installFromGitHubReleaseExpected: async (...args) => {
      installCalls += 1
      return packageInstaller.installFromGitHubReleaseExpected(...args, fetcher)
    },
    reconcileProvisioningOperation: (...args) => packageInstaller.reconcileProvisioningOperation(...args, fetcher),
  }

  const adapters = new AdapterRegistry()
  adapters.register({
    definitionId: definition.id,
    supportedOperations: ['inspect'],
    inspect: async () => ({ installed: false, version: null, runtimeState: 'not-installed', pid: null, checkedAt: new Date().toISOString() }),
    healthCheck: async () => ({ state: 'unknown', checkedAt: new Date().toISOString(), latencyMs: 0, checks: [], capabilities: [] }),
  })

  const startManager = () => startApiServer(registry, rootToken, adapters, 0, 5_000, releaseInstaller, clients)
  const makeClient = (baseUrl) => new McpWorkersClient({
    baseUrl,
    timeoutMs: 2_500,
    secretProviders: {
      resolve: async (selectedReference) => {
        assert.equal(selectedReference.providerId, 'keepassxc')
        assert.equal(selectedReference.reference.entryPath, reference.reference.entryPath)
        return clientToken
      },
      clearSession: () => undefined,
    },
    storePath: rootStorePath,
    secretStore: {
      encrypt: (value) => 'test-encrypted:' + Buffer.from(value).toString('base64'),
      decrypt: (value) => Buffer.from(value.slice('test-encrypted:'.length), 'base64').toString('utf8'),
    },
  })

  api = await startManager()
  let baseUrl = api.addresses.find((address) => address.startsWith('http://127.0.0.1:'))
  assert.ok(baseUrl, 'Manager must bind to an ephemeral IPv4 loopback port')

  client = makeClient(baseUrl)
  const connection = await client.connect(reference, 'test-only-unlock')
  assert.equal(connection.state, 'connected')

  const storedConnection = await readFile(rootStorePath, 'utf8')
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
  assert.equal(installed.result?.fileCount, expectedFileCount)
  assert.equal(installed.result?.totalBytes, expectedTotalBytes)
  assert.equal(installed.result?.commitSha, commitSha)
  assert.equal(installCalls, 1)

  const packageEntry = path.join(root, 'packages', definition.id, manifest.version, ...expectedEntrypoint.path.split('/'))
  const packageEntryBytes = await readFile(packageEntry)
  assert.equal(packageEntryBytes.length, expectedEntrypoint.size)
  assert.equal(sha256(packageEntryBytes), expectedEntrypoint.sha256)
  const installedStatus = await client.getPackageProvisioningOperation(preview.id)
  assert.equal(installedStatus.state, 'installed')
  assert.equal('installRoot' in (installedStatus.result ?? {}), false)

  const reconciliation = await packageInstaller.reconcileProvisioningOperation(
    definition,
    manifest.releaseTag,
    path.join(root, 'packages'),
    { operationId: preview.id, version: manifest.version, manifestSha256, archiveSha256 },
    fetcher,
  )
  assert.equal(reconciliation.status, 'installed')
  if (reconciliation.status === 'installed') assert.equal(reconciliation.result.commitSha, commitSha)

  const afterInstall = await client.getSnapshot()
  assert.deepEqual(afterInstall.instances, [], 'Package installation must not register or start a Worker Instance')

  const operationStore = await readFile(path.join(root, 'package-provisioning', 'operations.json'), 'utf8')
  assert.equal(operationStore.includes(clientToken), false)
  assert.equal(operationStore.includes(rootToken), false)

  await client.disconnect()
  client = null
  await api.close()
  api = null

  api = await startManager()
  baseUrl = api.addresses.find((address) => address.startsWith('http://127.0.0.1:'))
  assert.ok(baseUrl, 'Restarted Manager must bind to an ephemeral IPv4 loopback port')
  client = makeClient(baseUrl)
  await client.connect(reference, 'test-only-unlock')
  const afterRestart = await client.getPackageProvisioningOperation(preview.id)
  assert.equal(afterRestart.state, 'installed', 'Manager must preserve the terminal operation after restart')
  assert.deepEqual((await client.getSnapshot()).instances, [])

  process.stdout.write('Acceptance input: ' + (realReleaseDir ? 'REAL localmcp-v0.3.10 release assets' : 'synthetic fixture assets') + '\\n')
  process.stdout.write('DevKit McpWorkersClient ↔ isolated Manager API v1 Package Provisioning E2E passed: scoped auth, encrypted reference, exact preview, one-time approval, real PackageInstaller fixture download/extraction, verified inventory, reconciliation, durable restart and no Instance side effects.\n')
} finally {
  if (client) await client.disconnect().catch(() => undefined)
  if (api) await api.close()
  await rm(root, { recursive: true, force: true })
}
