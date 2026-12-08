import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { SecretProviderRegistry } from '../secrets/secret-provider.js'
import { McpWorkersApiError, McpWorkersClient, MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS } from './mcpworkers-client.js'

const token = 'a'.repeat(64)
const reference = {
  providerId: 'keepassxc',
  reference: {
    databasePath: 'C:\\KeePass\\vault.kdbx',
    entryPath: 'Dev Secrets / MCPWorkers / DevKit',
    attribute: 'Password',
  },
}

function response(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: vi.fn().mockReturnValue(null) },
    body: null,
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response
}

const tempDirectories: string[] = []

async function createClient(fetchImpl: typeof fetch, resolveSecret = token) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-mcpworkers-'))
  tempDirectories.push(directory)
  const secretProviders = {
    resolve: vi.fn().mockResolvedValue(resolveSecret),
    clearSession: vi.fn(),
    listEntries: vi.fn().mockResolvedValue([{
      path: 'Dev Secrets/MCPWorkers/DevKit',
      title: 'DevKit',
      groupPath: 'Dev Secrets/MCPWorkers',
    }]),
  } as unknown as SecretProviderRegistry
  const secretStore = {
    encrypt: (value: string) => 'encrypted:' + Buffer.from(value).toString('base64'),
    decrypt: (value: string) => Buffer.from(value.slice('encrypted:'.length), 'base64').toString('utf8'),
  }
  return new McpWorkersClient({
    fetchImpl,
    secretProviders,
    storePath: path.join(directory, 'mcpworkers-connection.json'),
    expectedSecretEntryPath: MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS.workerManagement,
    secretStore: secretStore as never,
  })
}

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })))
})

describe('McpWorkersClient', () => {
  it('lists KeePassXC entries in the Main Process using a password that never enters Renderer IPC', async () => {
    const client = await createClient(vi.fn().mockResolvedValue(response(200, {})))
    await expect(client.listKeePassEntries('C:\\KeePass\\vault.kdbx', 'master-password')).resolves.toEqual([{
      path: 'Dev Secrets/MCPWorkers/DevKit',
      title: 'DevKit',
      groupPath: 'Dev Secrets/MCPWorkers',
    }])
  })

  it('rejects invalid KeePassXC database paths before invoking the Secret Provider', async () => {
    const client = await createClient(vi.fn().mockResolvedValue(response(200, {})))
    await expect(client.listKeePassEntries('relative.kdbx', 'master-password')).rejects.toThrow(/absolute path/)
  })

  it('rejects the Tool Router KeePassXC entry for the DevKit management client', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(200, { definitions: [] }))
    const client = await createClient(fetchImpl)
    const routerReference = {
      ...reference,
      reference: { ...reference.reference, entryPath: 'Dev Secrets / MCPWorkers / Tool Router Read' },
    }

    await expect(client.connect(routerReference, 'master-password')).rejects.toThrow(/dedicated KeePassXC entry/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects a persisted connection that points at the Tool Router KeePassXC entry', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-mcpworkers-'))
    tempDirectories.push(directory)
    const wrongReference = {
      ...reference,
      reference: { ...reference.reference, entryPath: 'Dev Secrets / MCPWorkers / Tool Router Read' },
    }
    const secretStore = {
      encrypt: (value: string) => 'encrypted:' + Buffer.from(value).toString('base64'),
      decrypt: (value: string) => Buffer.from(value.slice('encrypted:'.length), 'base64').toString('utf8'),
    }
    const secretProviders = {
      resolve: vi.fn().mockResolvedValue(token),
      clearSession: vi.fn(),
    } as unknown as SecretProviderRegistry
    const storePath = path.join(directory, 'mcpworkers-connection.json')
    await fs.writeFile(storePath, JSON.stringify({
      schemaVersion: 1,
      baseUrl: 'http://127.0.0.1:43127',
      encryptedReference: secretStore.encrypt(JSON.stringify(wrongReference)),
    }), 'utf8')
    const client = new McpWorkersClient({
      secretProviders,
      storePath,
      expectedSecretEntryPath: MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS.workerManagement,
      secretStore: secretStore as never,
    })

    await expect(client.getConnectionStatus()).resolves.toMatchObject({ state: 'error' })
    expect(secretProviders.resolve).not.toHaveBeenCalled()
  })

  it('requires Worker credential entries to use the same KeePassXC database as the DevKit client token', async () => {
    const client = await createClient(vi.fn().mockResolvedValue(response(200, { definitions: [] })))
    await client.connect(reference, 'master-password')
    await expect(client.listKeePassEntries('D:\\\\Other\\\\vault.kdbx', 'master-password'))
      .rejects.toThrow(/same KeePassXC database/)
  })

  it('recognizes the documented API v1 liveness response without authenticating', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(200, {
      ok: true,
      service: 'mcpworkers',
      apiVersion: 1,
    }))
    const client = await createClient(fetchImpl)

    await expect(client.getHealth()).resolves.toEqual({
      state: 'reachable',
      baseUrl: 'http://127.0.0.1:43127',
      apiVersion: 1,
      detail: 'Manager API is reachable.',
    })
    expect(fetchImpl).toHaveBeenCalledWith(
      new URL('http://127.0.0.1:43127/v1/health'),
      expect.objectContaining({ method: 'GET', redirect: 'manual' }),
    )
  })

  it('recognizes an incompatible API response without exposing response content', async () => {
    const client = await createClient(vi.fn().mockResolvedValue(response(200, { ok: true, service: 'other', token: 'secret' })))
    await expect(client.getHealth()).resolves.toMatchObject({
      state: 'incompatible',
      detail: 'MCPWorkers API health response is incompatible with API v1.',
    })
  })

  it('classifies a missing health endpoint as incompatible', async () => {
    const client = await createClient(vi.fn().mockResolvedValue(response(404, {})))
    await expect(client.getHealth()).resolves.toMatchObject({ state: 'incompatible' })
  })

  it('rejects redirects and does not follow them', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(302, {}))
    const client = await createClient(fetchImpl)
    await expect(client.getHealth()).resolves.toMatchObject({ state: 'error' })
    expect(fetchImpl).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ redirect: 'manual' }))
  })

  it('returns a sanitized unavailable state for connection failures', async () => {
    const client = await createClient(vi.fn().mockRejectedValue(new Error('ECONNREFUSED secret-token')))
    await expect(client.getHealth()).resolves.toMatchObject({
      state: 'unavailable',
      detail: 'MCPWorkers API is not reachable on the configured loopback address.',
    })
  })

  it('accepts only plain HTTP loopback origins', async () => {
    for (const baseUrl of [
      'https://127.0.0.1:43127',
      'http://localhost:43127',
      'http://192.168.1.10:43127',
      'http://127.0.0.1:43127/path',
      'http://user:pass@127.0.0.1:43127',
    ]) {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-mcpworkers-url-'))
      tempDirectories.push(directory)
      expect(() => new McpWorkersClient({
        baseUrl,
        secretProviders: {} as SecretProviderRegistry,
        storePath: path.join(directory, 'connection.json'),
      })).toThrow()
    }
  })

  it('authenticates through KeePassXC, persists only an encrypted reference and reads the Registry', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(200, { definitions: [{ id: 'localmcp' }] }))
    const client = await createClient(fetchImpl)

    await expect(client.connect(reference, 'master-password')).resolves.toMatchObject({ state: 'connected' })
    expect(fetchImpl).toHaveBeenCalledWith(
      new URL('http://127.0.0.1:43127/v1/definitions'),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer ' + token }) }),
    )

    const file = await fs.readFile((client as unknown as { storePath: string }).storePath, 'utf8')
    expect(file).not.toContain(token)
    expect(file).not.toContain('master-password')
    expect(file).toContain('encryptedReference')
  })

  it('restores a saved KeePassXC reference as configured but locked after restart', async () => {
    const first = await createClient(vi.fn().mockResolvedValue(response(200, { definitions: [] })))
    await first.connect(reference, 'master-password')
    const storePath = (first as unknown as { storePath: string }).storePath
    const secretProviders = { resolve: vi.fn().mockResolvedValue(token) } as unknown as SecretProviderRegistry
    const second = new McpWorkersClient({
      secretProviders,
      fetchImpl: vi.fn().mockResolvedValue(response(200, { definitions: [] })),
      storePath,
      secretStore: {
        encrypt: (value: string) => 'encrypted:' + Buffer.from(value).toString('base64'),
        decrypt: (value: string) => Buffer.from(value.slice('encrypted:'.length), 'base64').toString('utf8'),
      } as never,
    })

    await expect(second.getConnectionStatus()).resolves.toMatchObject({ state: 'configured' })
    await expect(second.unlock('master-password')).resolves.toMatchObject({ state: 'connected' })
  })

  it('loads Worker Definitions and Instances only after authentication', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(200, { definitions: [{
        id: 'localmcp',
        name: 'LocalMCP',
        definitionVersion: '1.0.0',
        capabilities: [],
        platforms: ['win32-x64'],
        credentialRequirements: [{
          id: 'mcp-server-env',
          label: 'Upstream MCP server credentials',
          description: 'Optional credentials for configured upstream MCP servers.',
          requirement: 'configuration-dependent',
        }],
        repository: 'private/repo',
      }] }))
      .mockResolvedValueOnce(response(200, { instances: [{
        instanceId: '00000000-0000-4000-8000-000000000001', definitionId: 'localmcp', installedVersion: '1.0.0',
        enabled: true, runtimeState: 'stopped', healthState: 'unknown', role: 'none', priority: 0,
        verifiedCapabilities: [], lastError: 'secret-error', installRoot: 'C:\\\\Private\\\\Worker', configRef: 'private/config.json',
      }] }))
    const client = await createClient(fetchImpl)
    await expect(client.getSnapshot()).rejects.toThrow(/configured but locked/)
    await client.connect(reference, 'master-password')
    const snapshot = await client.getSnapshot()
    expect(snapshot).toMatchObject({
      definitions: [{ id: 'localmcp', name: 'LocalMCP', credentialRequirements: [{ id: 'mcp-server-env', label: 'Upstream MCP server credentials', description: 'Optional credentials for configured upstream MCP servers.', requirement: 'configuration-dependent' }] }],
      instances: [{ instanceId: '00000000-0000-4000-8000-000000000001' }],
    })
    const serialized = JSON.stringify(snapshot)
    expect(serialized).not.toContain('private/repo')
    expect(serialized).not.toContain('secret-error')
    expect(serialized).not.toContain('C:\\\\Private')
    expect(serialized).not.toContain('private/config.json')
  })

  it('does not expose raw API response content on authorization failures', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(403, { error: { code: 'INSUFFICIENT_SCOPE', message: 'raw secret text' } }))
    const client = await createClient(fetchImpl)
    await expect(client.connect(reference, 'master-password')).rejects.toThrow('The DevKit client does not have permission for this MCPWorkers operation.')
  })

  it('rejects malformed or non-KeePassXC secret references before resolving a secret', async () => {
    const client = await createClient(vi.fn())
    await expect(client.connect({ providerId: 'manual', reference: {} }, 'password')).rejects.toThrow(/must be stored in KeePassXC/)
    await expect(client.connect({ providerId: 'keepassxc', reference: { databasePath: 'relative', entryPath: 'x' } }, 'password')).rejects.toThrow(/database and entry paths/)
  })

  it('performs an explicit on-demand Instance health check through API v1', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(200, { state: 'healthy' }))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')
    await expect(client.checkInstanceHealth('00000000-0000-4000-8000-000000000001')).resolves.toEqual({ state: 'healthy' })
    expect(fetchImpl).toHaveBeenLastCalledWith(
      new URL('http://127.0.0.1:43127/v1/instances/00000000-0000-4000-8000-000000000001/health'),
      expect.objectContaining({ method: 'POST', redirect: 'manual' }),
    )
  })

  it('sends explicit lifecycle actions only to the Manager API', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(200, { action: 'start' }))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')
    await expect(client.lifecycle('00000000-0000-4000-8000-000000000001', 'start')).resolves.toEqual({ action: 'start' })
    expect(fetchImpl).toHaveBeenLastCalledWith(
      new URL('http://127.0.0.1:43127/v1/instances/00000000-0000-4000-8000-000000000001/lifecycle'),
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ action: 'start' }), headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) }),
    )
  })

  it('surfaces lifecycle conflicts without exposing the raw Manager response', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(409, { error: { code: 'CONFLICT', message: 'raw manager detail', retryable: false } }))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')

    await expect(client.lifecycle('00000000-0000-4000-8000-000000000001', 'start'))
      .rejects.toMatchObject({
        name: 'McpWorkersApiError',
        status: 409,
        code: 'CONFLICT',
        message: 'The Worker state changed or the requested action is not currently allowed. Refresh the Worker list and review its current state before retrying.',
      })
  })

  it('preserves ambiguous lifecycle operation identity and idempotency across reconnect until reconciliation', async () => {
    const operationId = '00000000-0000-4000-8000-000000000070'
    const instanceId = '00000000-0000-4000-8000-000000000001'
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(502, {
        operation: { id: operationId, instanceId, action: 'restart', state: 'outcome-unknown' },
        error: { code: 'OUTCOME_UNKNOWN', message: 'do not expose', retryable: false },
      }))
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(409, {
        operation: { id: operationId, instanceId, action: 'restart', state: 'outcome-unknown' },
        error: { code: 'OUTCOME_UNKNOWN', message: 'do not expose', retryable: false },
      }))
      .mockResolvedValueOnce(response(200, { operation: { id: operationId, instanceId, action: 'restart', state: 'reconciled' } }))
      .mockResolvedValueOnce(response(200, { operation: { id: operationId, instanceId, action: 'restart', state: 'reconciled' } }))
      .mockResolvedValueOnce(response(200, { operation: { state: 'succeeded' } }))
      .mockResolvedValueOnce(response(200, { operation: { state: 'succeeded' } }))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')

    const firstError = await client.lifecycle(instanceId, 'restart').then(
      () => { throw new Error('Expected an ambiguous lifecycle error.') },
      (error: unknown) => error,
    )
    expect(firstError).toMatchObject({
      name: 'McpWorkersApiError',
      status: 502,
      code: 'OUTCOME_UNKNOWN',
      operationId,
    })

    const firstHeaders = fetchImpl.mock.calls[1]?.[1]?.headers as Record<string, string>
    await client.disconnect()
    await client.connect(reference, 'master-password')

    await expect(client.lifecycle(instanceId, 'restart'))
      .rejects.toMatchObject({ name: 'McpWorkersApiError', status: 409, code: 'OUTCOME_UNKNOWN', operationId })
    const retryHeaders = fetchImpl.mock.calls[3]?.[1]?.headers as Record<string, string>
    expect(retryHeaders['Idempotency-Key']).toBe(firstHeaders['Idempotency-Key'])

    await client.getLifecycleOperation(operationId)
    expect(fetchImpl.mock.calls[4]?.[0]).toEqual(new URL('http://127.0.0.1:43127/v1/lifecycle-operations/' + operationId))
    await client.reconcileLifecycleOperation(operationId, 'stopped', '2026-12-08T04:00:00.000Z')
    expect(fetchImpl.mock.calls[5]?.[0]).toEqual(new URL('http://127.0.0.1:43127/v1/lifecycle-operations/' + operationId + '/reconcile'))

    await client.lifecycle(instanceId, 'restart')
    const newHeaders = fetchImpl.mock.calls[6]?.[1]?.headers as Record<string, string>
    expect(newHeaders['Idempotency-Key']).not.toBe(firstHeaders['Idempotency-Key'])
  })

  it('rejects invalid Instance IDs and unsupported lifecycle actions', async () => {
    const client = await createClient(vi.fn())
    await expect(client.checkInstanceHealth('invalid')).rejects.toThrow(/Instance ID is invalid/)
    await expect(client.lifecycle('invalid', 'start')).rejects.toThrow(/Instance ID is invalid/)
  })

  it('keeps startup resilient when saved settings are corrupt and allows explicit replacement', async () => {
    const client = await createClient(vi.fn().mockResolvedValue(response(200, { definitions: [] })))
    const storePath = (client as unknown as { storePath: string }).storePath
    await fs.writeFile(storePath, '{invalid json')
    await expect(client.getConnectionStatus()).resolves.toMatchObject({ state: 'error' })
    await expect(client.connect(reference, 'master-password')).resolves.toMatchObject({ state: 'connected' })
    await expect(client.getConnectionStatus()).resolves.toMatchObject({ state: 'connected' })
  })

  it('loads credential targets and hides provider identifiers from the UI contract', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(200, {
        instanceId: '00000000-0000-4000-8000-000000000001', revision: 3,
        credentials: { 'mcpServers.github.env.GITHUB_TOKEN': { provider: 'devkit-broker', reference: 'Dev Secrets/GitHub' } },
        targets: [{ target: 'mcpServers.github.env.GITHUB_TOKEN', server: 'github', variable: 'GITHUB_TOKEN', label: 'GitHub token', enabled: true }],
      }))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')
    await expect(client.getInstanceCredentials('00000000-0000-4000-8000-000000000001')).resolves.toEqual({
      instanceId: '00000000-0000-4000-8000-000000000001', revision: 3,
      credentials: { 'mcpServers.github.env.GITHUB_TOKEN': 'Dev Secrets/GitHub' },
      targets: [{ target: 'mcpServers.github.env.GITHUB_TOKEN', server: 'github', variable: 'GITHUB_TOKEN', label: 'GitHub token', enabled: true }],
    })
  })

  it('saves credential assignments through the narrow broker provider route', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(200, { revision: 4 }))
      .mockResolvedValueOnce(response(200, {
        instanceId: '00000000-0000-4000-8000-000000000001', revision: 4,
        credentials: { 'mcpServers.github.env.GITHUB_TOKEN': { provider: 'devkit-broker', reference: 'Dev Secrets/GitHub' } },
        targets: [{ target: 'mcpServers.github.env.GITHUB_TOKEN', server: 'github', variable: 'GITHUB_TOKEN', label: 'GitHub token', enabled: true }],
      }))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')
    await expect(client.assignInstanceCredentials('00000000-0000-4000-8000-000000000001', 3, {
      'mcpServers.github.env.GITHUB_TOKEN': 'Dev Secrets/GitHub',
    })).resolves.toMatchObject({ revision: 4 })
    expect(fetchImpl).toHaveBeenNthCalledWith(2,
      new URL('http://127.0.0.1:43127/v1/instances/00000000-0000-4000-8000-000000000001/credentials'),
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ expectedRevision: 3, credentials: {
          'mcpServers.github.env.GITHUB_TOKEN': { provider: 'devkit-broker', reference: 'Dev Secrets/GitHub' },
        } }),
      }),
    )
  })

  it('prepares an exact package preview while keeping the one-time challenge inside the Main Process', async () => {
    const operationId = '00000000-0000-4000-8000-000000000099'
    const challenge = 'z'.repeat(43)
    const expiresAt = new Date(Date.now() + 60_000).toISOString()
    const createdAt = new Date().toISOString()
    const operation = {
      id: operationId,
      state: 'awaiting-approval',
      contractVersion: '1',
      definitionId: 'localmcp',
      sourceRepository: 'Ten-Dark/LocalMCP',
      releaseTag: 'v1.2.3',
      version: '1.2.3',
      target: { os: process.platform, arch: process.arch },
      manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64),
      capabilities: ['mcp.tools'],
      permissions: ['network'],
      operationDigest: 'c'.repeat(64),
      approval: { challenge, expiresAt },
      createdAt,
    }
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(201, { operation }))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')

    const preview = await client.preparePackageProvisioning({
      definitionId: 'localmcp',
      releaseTag: 'v1.2.3',
      version: '1.2.3',
      idempotencyKey: 'devkit-intent-00000001',
    })

    expect(preview).toMatchObject({
      id: operationId,
      state: 'awaiting-approval',
      definitionId: 'localmcp',
      releaseTag: 'v1.2.3',
      version: '1.2.3',
      manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64),
      operationDigest: 'c'.repeat(64),
    })
    expect(JSON.stringify(preview)).not.toContain(challenge)
    expect(client.getPendingPackageProvisioningPreview(operationId)).toEqual(preview)
    expect(fetchImpl).toHaveBeenLastCalledWith(
      new URL('http://127.0.0.1:43127/v1/package-provisioning/operations'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer ' + token,
          'Idempotency-Key': 'devkit-intent-00000001',
        }),
        body: JSON.stringify({
          contractVersion: '1',
          definitionId: 'localmcp',
          releaseTag: 'v1.2.3',
          expected: { version: '1.2.3' },
          target: { os: process.platform, arch: process.arch },
        }),
      }),
    )
  })

  it('rejects floating releases, invalid semantic versions and weak idempotency keys before network access', async () => {
    const fetchImpl = vi.fn()
    const client = await createClient(fetchImpl)
    const base = { definitionId: 'localmcp', releaseTag: 'v1.2.3', version: '1.2.3', idempotencyKey: 'devkit-intent-00000001' }
    await expect(client.preparePackageProvisioning({ ...base, releaseTag: 'latest' })).rejects.toThrow(/concrete immutable release tag/)
    await expect(client.preparePackageProvisioning({ ...base, version: 'latest' })).rejects.toThrow(/concrete immutable release tag/)
    await expect(client.preparePackageProvisioning({ ...base, idempotencyKey: 'short' })).rejects.toThrow(/idempotency key/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('commits only a Main Process-held approval and returns the terminal operation result', async () => {
    const operationId = '00000000-0000-4000-8000-000000000098'
    const challenge = 'y'.repeat(43)
    const createdAt = new Date().toISOString()
    const expiresAt = new Date(Date.now() + 60_000).toISOString()
    const preparedOperation = {
      id: operationId, state: 'awaiting-approval', contractVersion: '1', definitionId: 'localmcp',
      sourceRepository: 'Ten-Dark/LocalMCP', releaseTag: 'v1.2.3', version: '1.2.3',
      target: { os: process.platform, arch: process.arch }, manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64), capabilities: ['mcp.tools'], permissions: ['network'],
      operationDigest: 'c'.repeat(64), approval: { challenge, expiresAt }, createdAt,
    }
    const installedOperation = {
      id: operationId, state: 'installed', definitionId: 'localmcp', sourceRepository: 'Ten-Dark/LocalMCP',
      releaseTag: 'v1.2.3', version: '1.2.3', target: { os: process.platform, arch: process.arch },
      manifestSha256: 'a'.repeat(64), archiveSha256: 'b'.repeat(64), createdAt, updatedAt: new Date().toISOString(),
      result: { packageRef: 'localmcp@1.2.3', fileCount: 4, totalBytes: 4096, commitSha: 'd'.repeat(40) },
    }
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(201, { operation: preparedOperation }))
      .mockResolvedValueOnce(response(200, { operation: installedOperation }))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')
    await client.preparePackageProvisioning({
      definitionId: 'localmcp', releaseTag: 'v1.2.3', version: '1.2.3', idempotencyKey: 'devkit-intent-00000002',
    })

    await expect(client.commitPreparedPackageProvisioning(operationId)).resolves.toMatchObject({
      state: 'installed',
      result: { packageRef: 'localmcp@1.2.3', fileCount: 4, totalBytes: 4096 },
    })
    expect(fetchImpl).toHaveBeenLastCalledWith(
      new URL('http://127.0.0.1:43127/v1/package-provisioning/operations/' + operationId + '/commit'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ approval: { challenge, operationDigest: 'c'.repeat(64) } }),
      }),
    )
    expect(client.getPendingPackageProvisioningPreview(operationId)).toBeNull()
    expect(fetchImpl.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/instances/'))).toEqual([])
  })

  it('discards one-time approval material when the commit outcome cannot be confirmed', async () => {
    const operationId = '00000000-0000-4000-8000-000000000096'
    const operation = {
      id: operationId, state: 'awaiting-approval', contractVersion: '1', definitionId: 'localmcp',
      sourceRepository: 'Ten-Dark/LocalMCP', releaseTag: 'v1.2.3', version: '1.2.3',
      target: { os: process.platform, arch: process.arch }, manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64), capabilities: [], permissions: [], operationDigest: 'c'.repeat(64),
      approval: { challenge: 'z'.repeat(43), expiresAt: new Date(Date.now() + 60_000).toISOString() },
      createdAt: new Date().toISOString(),
    }
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(201, { operation }))
      .mockRejectedValueOnce(new Error('socket hang up'))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')
    await client.preparePackageProvisioning({
      definitionId: 'localmcp', releaseTag: 'v1.2.3', version: '1.2.3', idempotencyKey: 'devkit-intent-00000004',
    })

    await expect(client.commitPreparedPackageProvisioning(operationId))
      .rejects.toThrow(/commit was not confirmed/)
    expect(client.getPendingPackageProvisioningPreview(operationId)).toBeNull()

    const callsAfterUncertainCommit = fetchImpl.mock.calls.length
    await expect(client.commitPreparedPackageProvisioning(operationId))
      .rejects.toThrow(/one-time approval is not available/)
    expect(fetchImpl).toHaveBeenCalledTimes(callsAfterUncertainCommit)
  })


  it('atomically consumes an approval before a concurrent commit can reuse it', async () => {
    const operationId = '00000000-0000-4000-8000-000000000095'
    const createdAt = new Date().toISOString()
    const operation = {
      id: operationId, state: 'awaiting-approval', contractVersion: '1', definitionId: 'localmcp',
      sourceRepository: 'Ten-Dark/LocalMCP', releaseTag: 'v1.2.3', version: '1.2.3',
      target: { os: process.platform, arch: process.arch }, manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64), capabilities: [], permissions: [], operationDigest: 'c'.repeat(64),
      approval: { challenge: 'q'.repeat(43), expiresAt: new Date(Date.now() + 60_000).toISOString() },
      createdAt,
    }
    const installedOperation = {
      id: operationId, state: 'installed', definitionId: 'localmcp', sourceRepository: 'Ten-Dark/LocalMCP',
      releaseTag: 'v1.2.3', version: '1.2.3', target: { os: process.platform, arch: process.arch },
      manifestSha256: 'a'.repeat(64), archiveSha256: 'b'.repeat(64),
      createdAt, updatedAt: new Date().toISOString(),
      result: { packageRef: 'localmcp@1.2.3', fileCount: 1, totalBytes: 512, commitSha: 'd'.repeat(40) },
    }
    let resolveCommit!: (value: Response) => void
    const pendingCommitResponse = new Promise<Response>((resolve) => { resolveCommit = resolve })
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(201, { operation }))
      .mockReturnValueOnce(pendingCommitResponse)
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')
    await client.preparePackageProvisioning({
      definitionId: 'localmcp', releaseTag: 'v1.2.3', version: '1.2.3', idempotencyKey: 'devkit-intent-00000005',
    })

    const firstCommit = client.commitPreparedPackageProvisioning(operationId)
    await Promise.resolve()
    await expect(client.commitPreparedPackageProvisioning(operationId))
      .rejects.toThrow(/one-time approval is not available/)
    expect(fetchImpl).toHaveBeenCalledTimes(3)

    resolveCommit(response(200, { operation: installedOperation }))
    await expect(firstCommit).resolves.toMatchObject({ state: 'installed' })
  })

  it('disconnect clears pending approval material from the Main Process', async () => {
    const operationId = '00000000-0000-4000-8000-000000000097'
    const operation = {
      id: operationId, state: 'awaiting-approval', contractVersion: '1', definitionId: 'localmcp',
      sourceRepository: 'Ten-Dark/LocalMCP', releaseTag: 'v1.2.3', version: '1.2.3',
      target: { os: process.platform, arch: process.arch }, manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64), capabilities: [], permissions: [], operationDigest: 'c'.repeat(64),
      approval: { challenge: 'x'.repeat(43), expiresAt: new Date(Date.now() + 60_000).toISOString() },
      createdAt: new Date().toISOString(),
    }
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(200, { definitions: [] }))
      .mockResolvedValueOnce(response(201, { operation }))
    const client = await createClient(fetchImpl)
    await client.connect(reference, 'master-password')
    await client.preparePackageProvisioning({
      definitionId: 'localmcp', releaseTag: 'v1.2.3', version: '1.2.3', idempotencyKey: 'devkit-intent-00000003',
    })
    await client.disconnect()
    expect(client.getPendingPackageProvisioningPreview(operationId)).toBeNull()
    await expect(client.commitPreparedPackageProvisioning(operationId)).rejects.toThrow(/one-time approval is not available/)
  })

  it('disconnects by clearing the in-memory token and saved encrypted reference', async () => {
    const client = await createClient(vi.fn().mockResolvedValue(response(200, { definitions: [] })))
    await client.connect(reference, 'master-password')
    await expect(client.disconnect()).resolves.toBe(true)
    await expect(client.getConnectionStatus()).resolves.toMatchObject({ state: 'disconnected' })
  })
})
