import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ToolRouterCallerSecretSummary } from '../../shared/tool-router.js'
import { OsSecretStore } from './os-secret-store.js'
import { ensureSafeDirectory } from '../workspace.js'

const STORE_SCHEMA_VERSION = 1 as const
const MAX_STORE_BYTES = 2 * 1024 * 1024
const MAX_CALLERS = 256
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const TOKEN_PATTERN = /^mcpwtr_[A-Za-z0-9_-]{43}$/
const CALLER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/

interface StoredCallerSecret {
  secretRefId: string
  callerId: string
  encryptedToken: string
  allowedTools: string[]
  createdAt: string
  updatedAt: string
}

interface CallerSecretDocument {
  schemaVersion: typeof STORE_SCHEMA_VERSION
  callers: StoredCallerSecret[]
}

export interface ToolRouterCallerSecretInput {
  secretRefId: string
  callerId: string
  token: string
  allowedTools: string[]
}

export interface ToolRouterSecretEncryption {
  isAvailable(): boolean
  encrypt(plaintext: string): string
  decrypt(encodedPayload: string): string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key))
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === value
}

function isStoredCallerSecret(value: unknown): value is StoredCallerSecret {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'secretRefId', 'callerId', 'encryptedToken', 'allowedTools', 'createdAt', 'updatedAt',
  ])) return false
  return typeof value.secretRefId === 'string' && UUID_PATTERN.test(value.secretRefId)
    && typeof value.callerId === 'string' && CALLER_ID_PATTERN.test(value.callerId)
    && typeof value.encryptedToken === 'string' && value.encryptedToken.length > 0
    && value.encryptedToken.length <= 32_768
    && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value.encryptedToken)
    && Array.isArray(value.allowedTools) && value.allowedTools.length > 0
    && value.allowedTools.length <= 2_048
    && value.allowedTools.every(tool => typeof tool === 'string' && tool.trim().length > 0
      && tool.length <= 256 && !tool.includes(','))
    && new Set(value.allowedTools).size === value.allowedTools.length
    && isTimestamp(value.createdAt) && isTimestamp(value.updatedAt)
}

function isDocument(value: unknown): value is CallerSecretDocument {
  if (!isRecord(value) || !hasOnlyKeys(value, ['schemaVersion', 'callers'])
    || value.schemaVersion !== STORE_SCHEMA_VERSION || !Array.isArray(value.callers)
    || value.callers.length > MAX_CALLERS || !value.callers.every(isStoredCallerSecret)) return false
  const refs = new Set<string>()
  const callerIds = new Set<string>()
  for (const caller of value.callers) {
    if (refs.has(caller.secretRefId) || callerIds.has(caller.callerId)) return false
    refs.add(caller.secretRefId)
    callerIds.add(caller.callerId)
  }
  return true
}

function toSummary(record: StoredCallerSecret): ToolRouterCallerSecretSummary {
  return {
    secretRefId: record.secretRefId,
    callerId: record.callerId,
    allowedTools: [...record.allowedTools],
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

/**
 * Stores Tool Router caller tokens encrypted with Electron safeStorage.
 * Only opaque references and non-secret metadata leave the Main Process.
 */
export class ToolRouterCallerSecretStore {
  private mutationQueue: Promise<void> = Promise.resolve()

  constructor(
    private readonly filePath: string,
    private readonly encryption: ToolRouterSecretEncryption = new OsSecretStore(),
  ) {
    if (!path.isAbsolute(filePath)) throw new Error('Tool Router caller secret store path must be absolute.')
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutationQueue.then(operation)
    this.mutationQueue = result.then(() => undefined, () => undefined)
    return result
  }

  private async readDocument(): Promise<CallerSecretDocument> {
    await ensureSafeDirectory(path.dirname(this.filePath))
    let stat: Awaited<ReturnType<typeof fs.lstat>>
    try {
      stat = await fs.lstat(this.filePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { schemaVersion: STORE_SCHEMA_VERSION, callers: [] }
      }
      throw new Error('Tool Router caller secret store is unavailable.', { cause: error })
    }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_STORE_BYTES) {
      throw new Error('Tool Router caller secret store is invalid or unsafe.')
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(await fs.readFile(this.filePath, 'utf8'))
    } catch {
      throw new Error('Tool Router caller secret store is corrupt; existing data was preserved.')
    }
    if (!isDocument(parsed)) {
      throw new Error('Tool Router caller secret store schema is invalid; refusing to continue.')
    }
    return parsed
  }

  private async writeDocument(document: CallerSecretDocument): Promise<void> {
    if (!isDocument(document)) throw new Error('Refusing to persist an invalid Tool Router caller secret document.')
    const serialized = JSON.stringify(document, null, 2)
    if (Buffer.byteLength(serialized, 'utf8') > MAX_STORE_BYTES) {
      throw new Error('Tool Router caller secret store exceeds its size limit.')
    }
    const directory = path.dirname(this.filePath)
    await ensureSafeDirectory(directory)
    try {
      const existing = await fs.lstat(this.filePath)
      if (!existing.isFile() || existing.isSymbolicLink()) {
        throw new Error('Tool Router caller secret store destination is unsafe.')
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }

    const temporaryPath = path.join(directory, '.' + path.basename(this.filePath) + '.' + randomUUID() + '.tmp')
    let handle: Awaited<ReturnType<typeof fs.open>> | undefined
    try {
      handle = await fs.open(temporaryPath, 'wx', 0o600)
      await handle.writeFile(serialized, 'utf8')
      await handle.sync()
      await handle.close()
      handle = undefined
      await fs.rename(temporaryPath, this.filePath)
    } catch {
      await handle?.close().catch(() => undefined)
      await fs.unlink(temporaryPath).catch(() => undefined)
      throw new Error('Tool Router caller secret store could not be persisted.')
    }
  }

  async save(input: ToolRouterCallerSecretInput): Promise<ToolRouterCallerSecretSummary> {
    return await this.enqueue(async () => {
      if (!this.encryption.isAvailable()) {
        throw new Error('OS-backed encryption is unavailable. Tool Router caller credentials cannot be saved safely.')
      }
      if (!input || typeof input.secretRefId !== 'string' || !UUID_PATTERN.test(input.secretRefId)
        || typeof input.callerId !== 'string' || !CALLER_ID_PATTERN.test(input.callerId)
        || typeof input.token !== 'string' || !TOKEN_PATTERN.test(input.token)
        || !Array.isArray(input.allowedTools) || input.allowedTools.length === 0
        || input.allowedTools.length > 2_048
        || input.allowedTools.some(tool => typeof tool !== 'string' || !tool.trim()
          || tool.length > 256 || tool.includes(','))) {
        throw new Error('Tool Router caller secret input is invalid.')
      }
      const allowedTools = [...new Set(input.allowedTools.map(tool => tool.trim()))].sort()
      const document = await this.readDocument()
      const existingByRef = document.callers.find(record => record.secretRefId === input.secretRefId)
      const existingByCaller = document.callers.find(record => record.callerId === input.callerId)
      if (existingByCaller && existingByCaller.secretRefId !== input.secretRefId) {
        throw new Error('Tool Router caller ID is already bound to another secret reference.')
      }
      if (!existingByRef && document.callers.length >= MAX_CALLERS) {
        throw new Error('Tool Router caller secret limit has been reached.')
      }
      const now = new Date().toISOString()
      const record: StoredCallerSecret = {
        secretRefId: input.secretRefId,
        callerId: input.callerId,
        encryptedToken: this.encryption.encrypt(input.token),
        allowedTools,
        createdAt: existingByRef?.createdAt ?? now,
        updatedAt: now,
      }
      if (existingByRef) {
        document.callers[document.callers.indexOf(existingByRef)] = record
      } else {
        document.callers.push(record)
      }
      await this.writeDocument(document)
      return toSummary(record)
    })
  }

  async get(secretRefId: string): Promise<ToolRouterCallerSecretSummary | null> {
    if (typeof secretRefId !== 'string' || !UUID_PATTERN.test(secretRefId)) {
      throw new Error('Tool Router caller secret reference is invalid.')
    }
    const record = (await this.readDocument()).callers.find(item => item.secretRefId === secretRefId)
    return record ? toSummary(record) : null
  }

  async list(): Promise<ToolRouterCallerSecretSummary[]> {
    return (await this.readDocument()).callers.map(toSummary)
  }

  async resolve(secretRefId: string): Promise<string> {
    if (typeof secretRefId !== 'string' || !UUID_PATTERN.test(secretRefId)) {
      throw new Error('Tool Router caller secret reference is invalid.')
    }
    if (!this.encryption.isAvailable()) {
      throw new Error('OS-backed encryption is unavailable; caller token cannot be resolved.')
    }
    const record = (await this.readDocument()).callers.find(item => item.secretRefId === secretRefId)
    if (!record) throw new Error('Tool Router caller secret reference was not found.')
    const token = this.encryption.decrypt(record.encryptedToken)
    if (!TOKEN_PATTERN.test(token)) {
      throw new Error('Stored Tool Router caller token is invalid; refusing to use it.')
    }
    return token
  }

  async delete(secretRefId: string): Promise<boolean> {
    return await this.enqueue(async () => {
      if (typeof secretRefId !== 'string' || !UUID_PATTERN.test(secretRefId)) {
        throw new Error('Tool Router caller secret reference is invalid.')
      }
      const document = await this.readDocument()
      const index = document.callers.findIndex(record => record.secretRefId === secretRefId)
      if (index < 0) return false
      document.callers.splice(index, 1)
      await this.writeDocument(document)
      return true
    })
  }
}
