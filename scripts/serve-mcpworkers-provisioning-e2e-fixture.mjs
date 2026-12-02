import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const metadataPath = process.argv[2]
if (!metadataPath || !path.isAbsolute(metadataPath)) throw new Error('An absolute fixture metadata path is required.')
if (!process.env.MCPWORKERS_REPO) throw new Error('MCPWORKERS_REPO must point to the compatible MCPWorkers checkout.')

const repoRoot = path.resolve(process.env.MCPWORKERS_REPO)
const managerSource = path.join(repoRoot, 'platform', 'worker-manager', 'dist')

const [
  { startApiServer },
  { RegistryStore },
  { ExternalClientStore },
  { AdapterRegistry },
  { WorkerDefinitionSchema },
  { PackageInstaller },
] = await Promise.all([
  import(pathToFileURL(path.join(managerSource, 'api', 'server.js')).href),
  import(pathToFileURL(path.join(managerSource, 'registry-store.js')).href),
  import(pathToFileURL(path.join(managerSource, 'external-clients.js')).href),
  import(pathToFileURL(path.join(managerSource, 'adapters', 'registry.js')).href),
  import(pathToFileURL(path.join(managerSource, 'contracts.js')).href),
  import(pathToFileURL(path.join(managerSource, 'package-installer.js')).href),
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

const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const root = await mkdtemp(path.join(os.tmpdir(), 'devkit-packaged-provisioning-manager-'))
const rootToken = 'e'.repeat(64)
const target = { os: process.platform, arch: process.arch }
const commitSha = 'c'.repeat(40)
const entryContent = Buffer.from('export const worker = "packaged-approval-e2e";\n')
const archive = makeZip('dist/index.js', entryContent)
const archiveSha256 = sha256(archive)
const definition = WorkerDefinitionSchema.parse({
  id: 'devkit-packaged-e2e-worker',
  name: 'DevKit Packaged Approval E2E Worker',
  definitionVersion: '1.0.0',
  contractVersion: '^1.0.0',
  source: { type: 'github-release', repository: 'fixture/devkit-packaged-e2e-worker', tagPrefix: 'fixture-v' },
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
  source: { type: 'github-release', repository: 'fixture/devkit-packaged-e2e-worker' },
  build: { commitSha, builtAt: new Date().toISOString() },
  target,
  runtime: { node: { minVersion: '20.0.0', maxExclusive: '30.0.0' } },
  entrypoints: { main: 'dist/index.js' },
  archive: {
    fileName: 'devkit-packaged-e2e-worker-1.2.3.zip',
    format: 'zip',
    size: archive.length,
    sha256: archiveSha256,
  },
  files: [{ path: 'dist/index.js', size: entryContent.length, sha256: sha256(entryContent) }],
}
const manifestBytes = Buffer.from(JSON.stringify(manifest))
const manifestSha256 = sha256(manifestBytes)
await mkdir(path.join(root, 'registry'), { recursive: true })
const registry = new RegistryStore(path.join(root, 'registry', 'registry.json'))
await registry.createDefinition(definition)
const clients = new ExternalClientStore(root)
const provisionClient = await clients.create({
  id: 'devkit-packaged-e2e',
  label: 'DevKit packaged provisioning E2E',
  scopes: ['workers.read', 'workers.packages.provision'],
})
const clientToken = provisionClient.token

function httpResponse(body, url = '', headers = {}) {
  const response = new Response(body, { status: 200, headers })
  Object.defineProperty(response, 'url', { value: url })
  return response
}

const fetcher = async (input, init) => {
  const requestUrl = new URL(String(input))
  const url = requestUrl.toString()
  const authorization = new Headers(init?.headers).get('authorization')
  if (requestUrl.hostname === 'api.github.com') assert.equal(authorization, 'Bearer test-github-token')
  else if (requestUrl.hostname === 'release-assets.githubusercontent.com') assert.equal(authorization, null)
  if (requestUrl.pathname.includes('/releases/tags/')) {
    return httpResponse(JSON.stringify({
      tag_name: manifest.releaseTag,
      draft: false,
      prerelease: false,
      assets: [
        { name: 'worker-release.json', url: 'https://api.github.com/repos/fixture/devkit-packaged-e2e-worker/releases/assets/1', size: manifestBytes.length },
        { name: manifest.archive.fileName, url: 'https://api.github.com/repos/fixture/devkit-packaged-e2e-worker/releases/assets/2', size: archive.length },
      ],
    }), url)
  }
  if (requestUrl.pathname.includes('/git/ref/tags/')) return httpResponse(JSON.stringify({ object: { type: 'commit', sha: commitSha } }), url)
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
  installFromGitHubRelease: async () => { throw new Error('Legacy root installer must not be used.') },
  installFromGitHubReleaseExpected: (...args) => packageInstaller.installFromGitHubReleaseExpected(...args, fetcher),
  reconcileProvisioningOperation: (...args) => packageInstaller.reconcileProvisioningOperation(...args, fetcher),
}
const adapters = new AdapterRegistry()
adapters.register({
  definitionId: definition.id,
  supportedOperations: ['inspect'],
  inspect: async () => ({ installed: false, version: null, runtimeState: 'not-installed', pid: null, checkedAt: new Date().toISOString() }),
  healthCheck: async () => ({ state: 'unknown', checkedAt: new Date().toISOString(), latencyMs: 0, checks: [], capabilities: [] }),
})

let api
async function startManager() {
  api = await startApiServer(registry, rootToken, adapters, 0, 5_000, releaseInstaller, clients)
  const address = api.addresses.find((item) => item.startsWith('http://127.0.0.1:'))
  assert.ok(address, 'Fixture Manager must bind to an ephemeral IPv4 loopback port')
  return address
}
let baseUrl = await startManager()

const control = createServer(async (request, response) => {
  if (request.method === 'POST' && request.url === '/restart') {
    try {
      await api.close()
      baseUrl = await startManager()
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ baseUrl }))
    } catch (error) {
      response.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
    }
    return
  }
  response.writeHead(404).end()
})
await new Promise((resolve, reject) => {
  control.once('error', reject)
  control.listen(0, '127.0.0.1', resolve)
})
const controlAddress = control.address()
assert.ok(controlAddress && typeof controlAddress === 'object')
await writeFile(metadataPath, JSON.stringify({
  baseUrl,
  controlUrl: 'http://127.0.0.1:' + controlAddress.port,
  root,
  clientToken,
  rootToken,
  definitionId: definition.id,
  releaseTag: manifest.releaseTag,
  version: manifest.version,
  target,
  manifestSha256,
  archiveSha256,
  commitSha,
  entryContent: entryContent.toString('utf8'),
  expectedFileCount: 1,
  expectedTotalBytes: entryContent.length,
}), 'utf8')

let shuttingDown = false
const shutdown = async () => {
  if (shuttingDown) return
  shuttingDown = true
  await new Promise((resolve) => control.close(resolve)).catch(() => undefined)
  if (api) await api.close().catch(() => undefined)
  await rm(root, { recursive: true, force: true }).catch(() => undefined)
}
process.once('SIGTERM', () => { void shutdown().finally(() => process.exit(0)) })
process.once('SIGINT', () => { void shutdown().finally(() => process.exit(0)) })
await new Promise(() => {})
