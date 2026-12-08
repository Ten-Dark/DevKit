import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { SecretReference, SecretProviderEntry, SecretProviderRegistry } from '../secrets/secret-provider.js'
import { OsSecretStore } from '../security/os-secret-store.js'

export type McpWorkersHealthStatus =
  | { state: 'reachable'; baseUrl: string; apiVersion: 1; detail: string }
  | { state: 'unavailable' | 'incompatible' | 'error'; baseUrl: string; detail: string }

export type McpWorkersConnectionStatus =
  | { state: 'connected'; baseUrl: string; detail: string }
  | { state: 'configured'; baseUrl: string; detail: string }
  | { state: 'disconnected' | 'unavailable' | 'error' | 'unauthorized' | 'insufficient-scope'; baseUrl: string; detail: string }

export interface McpWorkersCredentialRequirement {
  id: string
  label: string
  description: string
  requirement: 'optional' | 'configuration-dependent'
}

export interface McpWorkersCredentialTarget {
  target: string
  server: string
  variable: string
  label: string
  enabled: boolean
}

export interface McpWorkersCredentialAssignment {
  provider: string
  reference: string
}

export interface McpWorkersInstanceCredentials {
  instanceId: string
  revision: number
  credentials: Record<string, string>
  targets: McpWorkersCredentialTarget[]
}

export interface McpWorkersDefinition {
  id: string
  name: string
  definitionVersion: string
  workerVersion?: string
  capabilities: string[]
  platforms: string[]
  credentialRequirements?: McpWorkersCredentialRequirement[]
}

export interface McpWorkersInstance {
  instanceId: string
  definitionId: string
  installedVersion: string
  enabled: boolean
  runtimeState: string
  healthState: string
  role: string
  priority: number
  verifiedCapabilities: string[]
}

export interface McpWorkersSnapshot {
  definitions: McpWorkersDefinition[]
  instances: McpWorkersInstance[]
}

export type McpWorkersPackageProvisioningState = 'awaiting-approval' | 'installing' | 'installed' | 'failed' | 'reconciliation-required'

export interface McpWorkersPackageTarget {
  os: string
  arch: string
}

export interface McpWorkersPackageProvisioningPreview {
  id: string
  state: 'awaiting-approval'
  contractVersion: '1'
  definitionId: string
  sourceRepository: string
  releaseTag: string
  version: string
  target: McpWorkersPackageTarget
  manifestSha256: string
  archiveSha256: string
  capabilities: string[]
  permissions: string[]
  operationDigest: string
  expiresAt: string
  createdAt: string
}

export interface McpWorkersPackageProvisioningOperation {
  id: string
  state: McpWorkersPackageProvisioningState
  definitionId: string
  sourceRepository: string
  releaseTag: string
  version: string
  target: McpWorkersPackageTarget
  manifestSha256: string
  archiveSha256: string
  capabilities?: string[]
  permissions?: string[]
  result?: { packageRef: string; fileCount: number; totalBytes: number; commitSha: string }
  createdAt: string
  updatedAt: string
}

export interface McpWorkersPackageProvisioningInput {
  definitionId: string
  releaseTag: string
  version: string
  idempotencyKey: string
}



export const MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS = {
  workerManagement: 'Dev Secrets / MCPWorkers / DevKit',
  credentials: 'Dev Secrets / MCPWorkers / DevKit Credential Setup',
  packageProvisioning: 'Dev Secrets / MCPWorkers / DevKit Package Provisioning',
} as const

export interface McpWorkersClientOptions {
  baseUrl?: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
  secretProviders: SecretProviderRegistry
  storePath: string
  expectedSecretEntryPath?: string
  secretStore?: OsSecretStore
}
interface StoredConnection {
  schemaVersion: 1
  baseUrl: string
  encryptedReference: string
}

const DEFAULT_BASE_URL = 'http://127.0.0.1:43127'
const DEFAULT_TIMEOUT_MS = 2_500
const TOKEN_PATTERN = /^[a-f0-9]{64}$/i

function validateBaseUrl(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('MCPWorkers API URL is invalid.')
  }

  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname)
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('MCPWorkers API must use a plain HTTP loopback origin without credentials or URL decorations.')
  }

  return url.origin
}

function isHealthPayload(value: unknown): value is { ok: true; service: 'mcpworkers'; apiVersion: 1 } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return record.ok === true && record.service === 'mcpworkers' && record.apiVersion === 1
}

function isCredentialRequirement(value: unknown): value is McpWorkersCredentialRequirement {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.label === 'string'
    && typeof value.description === 'string'
    && (value.requirement === 'optional' || value.requirement === 'configuration-dependent')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SHA256_PATTERN = /^[a-f0-9]{64}$/i
const SEMVER_PATTERN = /^(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?(?:[+][0-9A-Za-z.-]+)?$/

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 128 && value.every((item) => typeof item === 'string' && item.length <= 256)
}

function parsePackageTarget(value: unknown): McpWorkersPackageTarget {
  if (!isRecord(value) || typeof value.os !== 'string' || value.os.length > 32
    || typeof value.arch !== 'string' || value.arch.length > 32) {
    throw new Error('MCPWorkers returned invalid package target metadata.')
  }
  return { os: value.os, arch: value.arch }
}

function parsePackageProvisioningOperation(value: unknown): McpWorkersPackageProvisioningOperation {
  if (!isRecord(value) || typeof value.id !== 'string' || !UUID_PATTERN.test(value.id)
    || !['awaiting-approval', 'installing', 'installed', 'failed', 'reconciliation-required'].includes(String(value.state))
    || typeof value.definitionId !== 'string' || typeof value.sourceRepository !== 'string'
    || typeof value.releaseTag !== 'string' || typeof value.version !== 'string'
    || !SHA256_PATTERN.test(String(value.manifestSha256)) || !SHA256_PATTERN.test(String(value.archiveSha256))
    || typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt))
    || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))) {
    throw new Error('MCPWorkers returned an invalid package provisioning operation.')
  }
  const target = parsePackageTarget(value.target)
  if (value.capabilities !== undefined && !isStringArray(value.capabilities)) throw new Error('MCPWorkers returned invalid package capabilities.')
  if (value.permissions !== undefined && !isStringArray(value.permissions)) throw new Error('MCPWorkers returned invalid package permissions.')
  let result: McpWorkersPackageProvisioningOperation['result']
  if (value.result !== undefined) {
    if (!isRecord(value.result) || typeof value.result.packageRef !== 'string'
      || !Number.isSafeInteger(value.result.fileCount) || (value.result.fileCount as number) < 0
      || !Number.isSafeInteger(value.result.totalBytes) || (value.result.totalBytes as number) < 0
      || typeof value.result.commitSha !== 'string') {
      throw new Error('MCPWorkers returned an invalid package installation result.')
    }
    result = {
      packageRef: value.result.packageRef,
      fileCount: value.result.fileCount as number,
      totalBytes: value.result.totalBytes as number,
      commitSha: value.result.commitSha,
    }
  }
  return {
    id: value.id,
    state: value.state as McpWorkersPackageProvisioningState,
    definitionId: value.definitionId,
    sourceRepository: value.sourceRepository,
    releaseTag: value.releaseTag,
    version: value.version,
    target,
    manifestSha256: value.manifestSha256 as string,
    archiveSha256: value.archiveSha256 as string,
    ...(value.capabilities !== undefined ? { capabilities: [...value.capabilities as string[]] } : {}),
    ...(value.permissions !== undefined ? { permissions: [...value.permissions as string[]] } : {}),
    ...(result ? { result } : {}),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}





async function readJsonBounded(response: Response, maxBytes = 2 * 1024 * 1024): Promise<unknown> {
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('MCPWorkers API response exceeds the configured size limit.')
  }
  if (!response.body) return response.json()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new Error('MCPWorkers API response exceeds the configured size limit.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown
  } catch (error) {
    throw new Error('MCPWorkers returned an invalid JSON response.', { cause: error })
  }
}

function validateSecretReference(value: unknown): SecretReference {
  if (!isRecord(value) || typeof value.providerId !== 'string' || !isRecord(value.reference)) {
    throw new Error('MCPWorkers KeePassXC secret reference is invalid.')
  }
  if (value.providerId !== 'keepassxc') {
    throw new Error('MCPWorkers client credentials must be stored in KeePassXC.')
  }
  const reference = value.reference
  if (typeof reference.databasePath !== 'string' || !path.isAbsolute(reference.databasePath)
    || typeof reference.entryPath !== 'string' || !reference.entryPath.trim()
    || (reference.attribute !== undefined && typeof reference.attribute !== 'string')) {
    throw new Error('MCPWorkers KeePassXC database and entry paths are required.')
  }
  return {
    providerId: 'keepassxc',
    reference: {
      databasePath: reference.databasePath,
      entryPath: reference.entryPath,
      attribute: typeof reference.attribute === 'string' ? reference.attribute : 'Password',
    },
  }
}

export class McpWorkersApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly operationId?: string,
  ) {
    super(message)
    this.name = 'McpWorkersApiError'
  }
}

export class McpWorkersClient {
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly secretProviders: SecretProviderRegistry
  private readonly storePath: string
  private readonly secretStore: OsSecretStore
  private readonly expectedSecretEntryPath?: string
  private token: string | null = null
  private secretReference: SecretReference | null = null
  private initialized = false
  private initializationError: string | null = null
  private readonly pendingPackageApprovals = new Map<string, { challenge: string; preview: McpWorkersPackageProvisioningPreview }>()
  private readonly pendingLifecycleKeys = new Map<string, string>()

  constructor(options: McpWorkersClientOptions) {
    this.baseUrl = validateBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL)
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 250 || this.timeoutMs > 10_000) {
      throw new Error('MCPWorkers health timeout must be between 250 and 10000 milliseconds.')
    }
    if (!path.isAbsolute(options.storePath)) throw new Error('MCPWorkers connection store path must be absolute.')
    if (options.expectedSecretEntryPath !== undefined
      && (!options.expectedSecretEntryPath.trim() || options.expectedSecretEntryPath.length > 2_048)) {
      throw new Error('MCPWorkers client KeePassXC entry path is invalid.')
    }
    this.expectedSecretEntryPath = options.expectedSecretEntryPath
    this.fetchImpl = options.fetchImpl ?? fetch
    this.secretProviders = options.secretProviders
    this.storePath = path.resolve(options.storePath)
    this.secretStore = options.secretStore ?? new OsSecretStore()
  }

  private validateConnectionReference(value: unknown): SecretReference {
    const reference = validateSecretReference(value)
    if (this.expectedSecretEntryPath && reference.reference.entryPath !== this.expectedSecretEntryPath) {
      throw new Error('Use the dedicated KeePassXC entry reserved for this MCPWorkers client. Do not reuse the Tool Router, credential or package-provisioning client entry.')
    }
    return reference
  }

  async initialize(): Promise<void> {
    if (this.initialized) return
    this.initialized = true
    try {
      const details = await fs.lstat(this.storePath)
      if (!details.isFile() || details.isSymbolicLink() || details.size > 16 * 1024) {
        throw new Error('MCPWorkers connection settings are not a regular bounded file.')
      }
      const parsed: unknown = JSON.parse(await fs.readFile(this.storePath, 'utf8'))
      if (!isRecord(parsed) || parsed.schemaVersion !== 1 || typeof parsed.baseUrl !== 'string'
        || typeof parsed.encryptedReference !== 'string') {
        throw new Error('MCPWorkers connection settings are invalid.')
      }
      if (validateBaseUrl(parsed.baseUrl) !== this.baseUrl) {
        throw new Error('Saved MCPWorkers API URL does not match the configured endpoint.')
      }
      const decoded = JSON.parse(this.secretStore.decrypt(parsed.encryptedReference)) as unknown
      this.secretReference = this.validateConnectionReference(decoded)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      this.secretReference = null
      this.initializationError = 'Saved MCPWorkers connection settings could not be decrypted or validated. Reconnect with a valid KeePassXC entry to replace them.'
    }
  }

  private async persistReference(reference: SecretReference): Promise<void> {
    const directory = path.dirname(this.storePath)
    await fs.mkdir(directory, { recursive: true })
    const payload: StoredConnection = {
      schemaVersion: 1,
      baseUrl: this.baseUrl,
      encryptedReference: this.secretStore.encrypt(JSON.stringify(reference)),
    }
    const temporaryPath = this.storePath + '.' + randomUUID() + '.tmp'
    const handle = await fs.open(temporaryPath, 'wx', 0o600)
    try {
      await handle.writeFile(JSON.stringify(payload), 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    try {
      await fs.rename(temporaryPath, this.storePath)
    } finally {
      await fs.rm(temporaryPath, { force: true })
    }
  }

  private async request<T>(pathname: string, init: RequestInit = {}, timeoutMs = this.timeoutMs): Promise<T> {
    if (!this.token) throw new Error('MCPWorkers is configured but locked. Unlock the KeePassXC client credential first.')
    let response: Response
    try {
      response = await this.fetchImpl(new URL(pathname, this.baseUrl), {
        ...init,
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + this.token,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...init.headers,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new Error('MCPWorkers API request timed out.', { cause: error })
      }
      throw new Error('MCPWorkers API is unavailable on the configured loopback address.', { cause: error })
    }
    if (response.status >= 300 && response.status < 400) throw new Error('MCPWorkers API redirects are not accepted.')
    if (response.status === 401) throw new McpWorkersApiError('MCPWorkers rejected the saved client credential. Unlock or re-provision the KeePassXC entry.', 401, 'UNAUTHORIZED')
    if (response.status === 403) throw new McpWorkersApiError('The DevKit client does not have permission for this MCPWorkers operation.', 403, 'INSUFFICIENT_SCOPE')
    if (!response.ok) {
      let code: string | undefined
      let operationId: string | undefined
      try {
        const body: unknown = await readJsonBounded(response, 16 * 1024)
        if (isRecord(body)) {
          if (isRecord(body.error) && typeof body.error.code === 'string') code = body.error.code
          if (isRecord(body.operation) && typeof body.operation.id === 'string') operationId = body.operation.id
          else if (typeof body.operationId === 'string') operationId = body.operationId
        }
      } catch { /* Do not expose arbitrary response content. */ }
      if (code === 'OUTCOME_UNKNOWN') {
        throw new McpWorkersApiError(
          'The lifecycle request may have taken effect, but MCPWorkers could not confirm the result. Inspect the Worker state before issuing another lifecycle action.',
          response.status,
          code,
          operationId,
        )
      }

      if (response.status === 409) {
        throw new McpWorkersApiError(
          'The Worker state changed or the requested action is not currently allowed. Refresh the Worker list and review its current state before retrying.',
          409,
          code ?? 'CONFLICT',
        )
      }
      throw new McpWorkersApiError('MCPWorkers API request failed (HTTP ' + response.status + ').', response.status, code)
    }
    if (response.status === 204) return undefined as T
    try {
      return await readJsonBounded(response) as T
    } catch {
      throw new Error('MCPWorkers returned an invalid API response.')
    }
  }

  async getHealth(): Promise<McpWorkersHealthStatus> {
    try {
      const response = await this.fetchImpl(new URL('/v1/health', this.baseUrl), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      })

      if (response.status >= 300 && response.status < 400) {
        return { state: 'error', baseUrl: this.baseUrl, detail: 'MCPWorkers API redirects are not accepted.' }
      }
      if (response.status === 404) {
        return { state: 'incompatible', baseUrl: this.baseUrl, detail: 'MCPWorkers API v1 health endpoint was not found.' }
      }
      if (!response.ok) {
        return { state: 'error', baseUrl: this.baseUrl, detail: 'MCPWorkers API health request failed (HTTP ' + response.status + ').' }
      }

      let payload: unknown
      try {
        payload = await readJsonBounded(response, 16 * 1024)
      } catch {
        return { state: 'incompatible', baseUrl: this.baseUrl, detail: 'MCPWorkers returned an invalid health response.' }
      }
      if (!isHealthPayload(payload)) {
        return { state: 'incompatible', baseUrl: this.baseUrl, detail: 'MCPWorkers API health response is incompatible with API v1.' }
      }
      return {
        state: 'reachable',
        baseUrl: this.baseUrl,
        apiVersion: 1,
        detail: 'Manager API is reachable.',
      }
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
      return {
        state: 'unavailable',
        baseUrl: this.baseUrl,
        detail: timedOut
          ? 'MCPWorkers API did not respond before the health-check timeout.'
          : 'MCPWorkers API is not reachable on the configured loopback address.',
      }
    }
  }

  async getConnectionStatus(): Promise<McpWorkersConnectionStatus> {
    await this.initialize()
    if (this.initializationError) return { state: 'error', baseUrl: this.baseUrl, detail: this.initializationError }
    if (!this.secretReference) return { state: 'disconnected', baseUrl: this.baseUrl, detail: 'No MCPWorkers client credential is configured.' }
    if (!this.token) return { state: 'configured', baseUrl: this.baseUrl, detail: 'KeePassXC client credential is configured. Unlock to authenticate.' }
    try {
      await this.request<{ definitions: unknown[] }>('/v1/definitions')
      return { state: 'connected', baseUrl: this.baseUrl, detail: 'Authenticated with MCPWorkers API v1.' }
    } catch (error) {
      if (error instanceof McpWorkersApiError && error.status === 401) return { state: 'unauthorized', baseUrl: this.baseUrl, detail: error.message }
      if (error instanceof McpWorkersApiError && error.status === 403) return { state: 'insufficient-scope', baseUrl: this.baseUrl, detail: error.message }
      return { state: 'error', baseUrl: this.baseUrl, detail: error instanceof Error ? error.message : 'MCPWorkers authentication failed.' }
    }
  }

  async preparePackageProvisioning(input: McpWorkersPackageProvisioningInput): Promise<McpWorkersPackageProvisioningPreview> {
    await this.initialize()
    if (!isRecord(input)) throw new Error('Package provisioning request is invalid.')
    const { definitionId, releaseTag, version, idempotencyKey } = input
    const hasControlCharacters = (value: string) => [...value].some((character) => {
      const code = character.charCodeAt(0)
      return code < 32 || code === 127
    })
    if (typeof definitionId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(definitionId)
      || typeof releaseTag !== 'string' || !releaseTag.trim() || releaseTag.length > 128
      || hasControlCharacters(releaseTag) || releaseTag.trim().toLowerCase() === 'latest'
      || typeof version !== 'string' || !SEMVER_PATTERN.test(version)
      || typeof idempotencyKey !== 'string' || idempotencyKey.length < 16 || idempotencyKey.length > 128
      || [...idempotencyKey].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) > 126)) {
      throw new Error('Package provisioning request is invalid. Use a concrete immutable release tag, semantic version and 16–128 character idempotency key.')
    }
    const target = { os: process.platform, arch: process.arch }
    const payload = await this.request<unknown>('/v1/package-provisioning/operations', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({
        contractVersion: '1',
        definitionId,
        releaseTag: releaseTag.trim(),
        expected: { version },
        target,
      }),
    }, 10_000)
    if (!isRecord(payload) || !isRecord(payload.operation)) throw new Error('MCPWorkers returned an invalid package provisioning preview.')
    const operation = payload.operation
    const approval = operation.approval
    const returnedTarget = parsePackageTarget(operation.target)
    const repositoryParts = typeof operation.sourceRepository === 'string' ? operation.sourceRepository.split('/') : []
    const challenge = isRecord(approval) && typeof approval.challenge === 'string' ? approval.challenge : ''
    if (operation.state !== 'awaiting-approval' || operation.contractVersion !== '1'
      || typeof operation.id !== 'string' || !UUID_PATTERN.test(operation.id)
      || operation.definitionId !== definitionId || operation.releaseTag !== releaseTag.trim()
      || operation.version !== version || repositoryParts.length !== 2
      || repositoryParts.some((part) => !part || [...part].some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127))
      || returnedTarget.os !== target.os || returnedTarget.arch !== target.arch
      || !SHA256_PATTERN.test(String(operation.manifestSha256)) || !SHA256_PATTERN.test(String(operation.archiveSha256))
      || !SHA256_PATTERN.test(String(operation.operationDigest))
      || !isStringArray(operation.capabilities) || !isStringArray(operation.permissions)
      || typeof operation.createdAt !== 'string' || !Number.isFinite(Date.parse(operation.createdAt))
      || challenge.length < 32 || challenge.length > 512
      || [...challenge].some((character) => character.charCodeAt(0) < 33 || character.charCodeAt(0) > 126)
      || !isRecord(approval) || typeof approval.expiresAt !== 'string'
      || !Number.isFinite(Date.parse(approval.expiresAt)) || Date.parse(approval.expiresAt) <= Date.now()) {
      throw new Error('MCPWorkers returned an invalid or mismatched package approval preview.')
    }
    const preview: McpWorkersPackageProvisioningPreview = {
      id: operation.id,
      state: 'awaiting-approval',
      contractVersion: '1',
      definitionId: operation.definitionId,
      sourceRepository: operation.sourceRepository as string,
      releaseTag: operation.releaseTag,
      version: operation.version,
      target: returnedTarget,
      manifestSha256: operation.manifestSha256 as string,
      archiveSha256: operation.archiveSha256 as string,
      capabilities: [...operation.capabilities as string[]],
      permissions: [...operation.permissions as string[]],
      operationDigest: operation.operationDigest as string,
      expiresAt: approval.expiresAt,
      createdAt: operation.createdAt,
    }
    this.pendingPackageApprovals.set(preview.id, { challenge, preview })
    while (this.pendingPackageApprovals.size > 32) {
      const oldest = this.pendingPackageApprovals.keys().next().value
      if (!oldest) break
      this.pendingPackageApprovals.delete(oldest)
    }
    return preview
  }

  getPendingPackageProvisioningPreview(operationId: string): McpWorkersPackageProvisioningPreview | null {
    if (!UUID_PATTERN.test(operationId)) throw new Error('Package provisioning operation ID is invalid.')
    return this.pendingPackageApprovals.get(operationId)?.preview ?? null
  }

  discardPreparedPackageProvisioningApproval(operationId: string): void {
    if (!UUID_PATTERN.test(operationId)) throw new Error('Package provisioning operation ID is invalid.')
    this.pendingPackageApprovals.delete(operationId)
  }

  async commitPreparedPackageProvisioning(operationId: string): Promise<McpWorkersPackageProvisioningOperation> {
    await this.initialize()
    if (!UUID_PATTERN.test(operationId)) throw new Error('Package provisioning operation ID is invalid.')
    const pending = this.pendingPackageApprovals.get(operationId)
    if (!pending) throw new Error('The one-time approval is not available in this DevKit session. Prepare a new package operation.')
    if (Date.parse(pending.preview.expiresAt) <= Date.now()) {
      this.pendingPackageApprovals.delete(operationId)
      throw new Error('The package approval preview expired. Prepare a new operation before installing.')
    }
    // Consume before the first network await so concurrent IPC requests cannot reuse it.
    this.pendingPackageApprovals.delete(operationId)
    let response: unknown
    try {
      response = await this.request<unknown>('/v1/package-provisioning/operations/' + encodeURIComponent(operationId) + '/commit', {
        method: 'POST',
        body: JSON.stringify({ approval: { challenge: pending.challenge, operationDigest: pending.preview.operationDigest } }),
      }, 10_000)
    } catch (error) {
      throw new Error(
        'Package commit was not confirmed. The one-time approval was discarded. Refresh the operation status before taking further action.',
        { cause: error },
      )
    }
    if (!isRecord(response) || !isRecord(response.operation)) {
      throw new Error('MCPWorkers returned an invalid package commit response. Refresh the operation status before retrying.')
    }
    let operation = parsePackageProvisioningOperation(response.operation)
    const deadline = Date.now() + 5 * 60_000
    while (operation.state === 'installing' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      operation = await this.getPackageProvisioningOperation(operationId)
    }
    return operation
  }

  async getPackageProvisioningOperation(operationId: string): Promise<McpWorkersPackageProvisioningOperation> {
    await this.initialize()
    if (!UUID_PATTERN.test(operationId)) throw new Error('Package provisioning operation ID is invalid.')
    const response = await this.request<unknown>('/v1/package-provisioning/operations/' + encodeURIComponent(operationId), {}, 10_000)
    if (!isRecord(response) || !isRecord(response.operation)) throw new Error('MCPWorkers returned an invalid package operation status.')
    return parsePackageProvisioningOperation(response.operation)
  }

  async listKeePassEntries(databasePath: string, unlockPassword: string): Promise<SecretProviderEntry[]> {
    if (typeof databasePath !== 'string' || !path.isAbsolute(databasePath)
      || databasePath.length > 4_096 || /[\r\n\0]/.test(databasePath)) {
      throw new Error('KeePassXC database path must be an absolute path.')
    }
    if (typeof unlockPassword !== 'string' || !unlockPassword || unlockPassword.length > 4_096
      || /[\r\n\0]/.test(unlockPassword)) {
      throw new Error('KeePassXC master password is required.')
    }
    if (this.secretReference && path.resolve(databasePath).toLowerCase() !== path.resolve(this.secretReference.reference.databasePath as string).toLowerCase()) {
      throw new Error('Use the same KeePassXC database as the DevKit connection for Worker credentials.')
    }
    return this.secretProviders.listEntries({
      providerId: 'keepassxc',
      reference: { databasePath: path.resolve(databasePath) },
    }, unlockPassword)
  }

  async connect(referenceInput: unknown, unlockPassword?: string): Promise<McpWorkersConnectionStatus> {
    await this.initialize()
    if (unlockPassword !== undefined && (typeof unlockPassword !== 'string' || !unlockPassword || unlockPassword.length > 4_096
      || /[\r\n\0]/.test(unlockPassword))) throw new Error('KeePassXC master password is invalid.')
    const reference = this.validateConnectionReference(referenceInput)
    const token = unlockPassword === undefined
      ? await this.secretProviders.resolve(reference)
      : await this.secretProviders.resolve(reference, unlockPassword)
    if (!TOKEN_PATTERN.test(token)) throw new Error('KeePassXC entry must contain a 64-character hexadecimal MCPWorkers client token.')
    const previousToken = this.token
    const previousReference = this.secretReference
    const previousInitializationError = this.initializationError
    this.initializationError = null
    this.token = token
    this.secretReference = reference
    try {
      await this.request<{ definitions: unknown[] }>('/v1/definitions')
      await this.persistReference(reference)
    } catch (error) {
      this.token = previousToken
      this.secretReference = previousReference
      this.initializationError = previousInitializationError
      throw error
    }
    return { state: 'connected', baseUrl: this.baseUrl, detail: 'Authenticated with MCPWorkers API v1.' }
  }

  async unlock(unlockPassword: string): Promise<McpWorkersConnectionStatus> {
    await this.initialize()
    if (this.initializationError) return { state: 'error', baseUrl: this.baseUrl, detail: this.initializationError }
    if (!this.secretReference) return { state: 'disconnected', baseUrl: this.baseUrl, detail: 'No MCPWorkers client credential is configured.' }
    if (typeof unlockPassword !== 'string' || !unlockPassword || unlockPassword.length > 4_096
      || /[\r\n\0]/.test(unlockPassword)) throw new Error('KeePassXC master password is required.')
    const token = await this.secretProviders.resolve(this.secretReference, unlockPassword)
    if (!TOKEN_PATTERN.test(token)) throw new Error('KeePassXC entry must contain a 64-character hexadecimal MCPWorkers client token.')
    this.token = token
    try {
      await this.request<{ definitions: unknown[] }>('/v1/definitions')
    } catch (error) {
      this.token = null
      throw error
    }
    return { state: 'connected', baseUrl: this.baseUrl, detail: 'Authenticated with MCPWorkers API v1.' }
  }

  async resolveWorkerCredential(entryPath: string): Promise<string> {
    await this.initialize()
    if (!this.secretReference) throw new Error('Connect DevKit to MCPWorkers before resolving Worker credentials.')
    if (typeof entryPath !== 'string' || !entryPath.trim() || entryPath.length > 2_048
      || /[\r\n\0]/u.test(entryPath)) throw new Error('KeePassXC entry reference is invalid.')
    return this.secretProviders.resolve({
      providerId: 'keepassxc',
      reference: {
        databasePath: this.secretReference.reference.databasePath,
        entryPath: entryPath.trim(),
        attribute: 'Password',
      },
    })
  }

  dispose(): void {
    this.token = null
    this.pendingPackageApprovals.clear()
    this.pendingLifecycleKeys.clear()
  }

  async disconnect(): Promise<boolean> {
    const hadConnection = Boolean(this.secretReference || this.token || this.initializationError)
    this.pendingPackageApprovals.clear()
    // Keep pending lifecycle keys across an explicit disconnect/reconnect. The Manager may
    // still have an outcome-unknown operation that must be replayed with the same key.
    this.token = null
    this.secretReference = null
    this.initializationError = null
    this.initialized = true
    this.secretProviders.clearSession('keepassxc')
    await fs.rm(this.storePath, { force: true })
    return hadConnection
  }

  async getSnapshot(): Promise<McpWorkersSnapshot> {
    await this.initialize()
    const [definitions, instances] = await Promise.all([
      this.request<{ definitions: unknown }>('/v1/definitions'),
      this.request<{ instances: unknown }>('/v1/instances'),
    ])
    if (!Array.isArray(definitions.definitions) || definitions.definitions.length > 500
      || !definitions.definitions.every((item) => isRecord(item)
        && typeof item.id === 'string' && typeof item.name === 'string'
        && typeof item.definitionVersion === 'string'
        && Array.isArray(item.capabilities) && item.capabilities.every((value) => typeof value === 'string')
        && Array.isArray(item.platforms) && item.platforms.every((value) => typeof value === 'string')
        && (item.credentialRequirements === undefined || (Array.isArray(item.credentialRequirements) && item.credentialRequirements.every(isCredentialRequirement))))) {
      throw new Error('MCPWorkers returned an invalid or oversized Definition list.')
    }
    if (!Array.isArray(instances.instances) || instances.instances.length > 500
      || !instances.instances.every((item) => isRecord(item)
        && typeof item.instanceId === 'string' && /^[0-9a-f-]{36}$/i.test(item.instanceId)
        && typeof item.definitionId === 'string' && typeof item.installedVersion === 'string'
        && typeof item.enabled === 'boolean' && typeof item.runtimeState === 'string'
        && typeof item.healthState === 'string' && typeof item.role === 'string'
        && typeof item.priority === 'number'
        && Array.isArray(item.verifiedCapabilities) && item.verifiedCapabilities.every((value) => typeof value === 'string'))) {
      throw new Error('MCPWorkers returned an invalid or oversized Instance list.')
    }
    return {
      definitions: definitions.definitions.map((item) => ({
        id: item.id as string,
        name: item.name as string,
        definitionVersion: item.definitionVersion as string,
        ...(typeof item.workerVersion === 'string' ? { workerVersion: item.workerVersion } : {}),
        capabilities: [...item.capabilities as string[]],
        platforms: [...item.platforms as string[]],
        ...(Array.isArray(item.credentialRequirements) ? { credentialRequirements: [...item.credentialRequirements as McpWorkersCredentialRequirement[]] } : {}),
      })),
      instances: instances.instances.map((item) => ({
        instanceId: item.instanceId as string,
        definitionId: item.definitionId as string,
        installedVersion: item.installedVersion as string,
        enabled: item.enabled as boolean,
        runtimeState: item.runtimeState as string,
        healthState: item.healthState as string,
        role: item.role as string,
        priority: item.priority as number,
        verifiedCapabilities: [...item.verifiedCapabilities as string[]],
      })),
    }
  }

  async checkInstanceHealth(instanceId: string): Promise<unknown> {
    if (!/^[0-9a-f-]{36}$/i.test(instanceId)) throw new Error('MCPWorkers Instance ID is invalid.')
    return this.request('/v1/instances/' + encodeURIComponent(instanceId) + '/health', {
      method: 'POST',
      body: JSON.stringify({}),
    }, 15_000)
  }

  async getInstanceCredentials(instanceId: string): Promise<McpWorkersInstanceCredentials> {
    if (!/^[0-9a-f-]{36}$/i.test(instanceId)) throw new Error('MCPWorkers Instance ID is invalid.')
    const result = await this.request<unknown>('/v1/instances/' + encodeURIComponent(instanceId) + '/credentials')
    if (!isRecord(result) || result.instanceId !== instanceId || !Number.isSafeInteger(result.revision)
      || !isRecord(result.credentials) || !Array.isArray(result.targets) || result.targets.length > 500) {
      throw new Error('MCPWorkers returned invalid Worker credential assignments.')
    }
    const credentials: Record<string, string> = {}
    for (const [target, assignment] of Object.entries(result.credentials)) {
      if (!isRecord(assignment) || typeof assignment.provider !== 'string'
        || typeof assignment.reference !== 'string' || assignment.reference.length > 512) {
        throw new Error('MCPWorkers returned an invalid Worker credential reference.')
      }
      credentials[target] = assignment.reference
    }
    const targets = result.targets.map((target) => {
      if (!isRecord(target) || typeof target.target !== 'string' || typeof target.server !== 'string'
        || typeof target.variable !== 'string' || typeof target.label !== 'string' || typeof target.enabled !== 'boolean') {
        throw new Error('MCPWorkers returned invalid credential target metadata.')
      }
      return { target: target.target, server: target.server, variable: target.variable, label: target.label, enabled: target.enabled }
    })
    return { instanceId, revision: result.revision as number, credentials, targets }
  }

  async assignInstanceCredentials(instanceId: string, expectedRevision: number, references: Record<string, string>): Promise<McpWorkersInstanceCredentials> {
    if (!/^[0-9a-f-]{36}$/i.test(instanceId)) throw new Error('MCPWorkers Instance ID is invalid.')
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !isRecord(references)) {
      throw new Error('Worker credential assignment revision or mapping is invalid.')
    }
    const credentials: Record<string, { provider: string; reference: string }> = {}
    for (const [target, reference] of Object.entries(references)) {
      if (!target || target.length > 512 || typeof reference !== 'string' || !reference.trim()
        || reference.length > 512 || /[\r\n\0]/u.test(reference)) {
        throw new Error('A Worker credential target or KeePassXC entry reference is invalid.')
      }
      credentials[target] = { provider: 'devkit-broker', reference: reference.trim() }
    }
    await this.request('/v1/instances/' + encodeURIComponent(instanceId) + '/credentials', {
      method: 'PUT',
      body: JSON.stringify({ expectedRevision, credentials }),
    }, 30_000)
    return this.getInstanceCredentials(instanceId)
  }

  async lifecycle(instanceId: string, action: 'start' | 'stop' | 'restart', idempotencyKey?: string): Promise<unknown> {
    if (!/^[0-9a-f-]{36}$/i.test(instanceId)) throw new Error('MCPWorkers Instance ID is invalid.')
    const operationKey = instanceId + ':' + action
    const key = idempotencyKey ?? this.pendingLifecycleKeys.get(operationKey) ?? randomUUID()
    if (key.length < 16 || key.length > 128
      || [...key].some((char) => char.charCodeAt(0) < 33 || char.charCodeAt(0) > 126)) {
      throw new Error('MCPWorkers lifecycle idempotency key is invalid.')
    }
    this.pendingLifecycleKeys.set(operationKey, key)
    try {
      const result = await this.request<unknown>('/v1/instances/' + encodeURIComponent(instanceId) + '/lifecycle', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ action }),
      }, 120_000)
      if (isRecord(result) && isRecord(result.operation)
        && ['succeeded', 'failed'].includes(String(result.operation.state))) {
        this.pendingLifecycleKeys.delete(operationKey)
      }
      return result
    } catch (error) {
      if (error instanceof McpWorkersApiError && error.status === 409 && error.code !== 'OUTCOME_UNKNOWN') {
        this.pendingLifecycleKeys.delete(operationKey)
      }
      throw error
    }
  }
  async getLifecycleOperation(operationId: string): Promise<unknown> {
    if (!/^[0-9a-f-]{36}$/i.test(operationId)) throw new Error('MCPWorkers lifecycle operation ID is invalid.')
    return this.request('/v1/lifecycle-operations/' + encodeURIComponent(operationId))
  }

  async reconcileLifecycleOperation(
    operationId: string,
    expectedRuntimeState: string,
    expectedUpdatedAt: string,
  ): Promise<unknown> {
    if (!/^[0-9a-f-]{36}$/i.test(operationId)) throw new Error('MCPWorkers lifecycle operation ID is invalid.')
    if (!expectedRuntimeState || expectedRuntimeState.length > 32 || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
      throw new Error('MCPWorkers lifecycle reconciliation state is invalid.')
    }
    const result = await this.request<unknown>('/v1/lifecycle-operations/' + encodeURIComponent(operationId) + '/reconcile', {
      method: 'POST',
      body: JSON.stringify({ expectedRuntimeState, expectedUpdatedAt }),
    }, 120_000)
    if (isRecord(result) && isRecord(result.operation)
      && typeof result.operation.instanceId === 'string'
      && typeof result.operation.action === 'string') {
      this.pendingLifecycleKeys.delete(result.operation.instanceId + ':' + result.operation.action)
    }
    return result
  }
}
