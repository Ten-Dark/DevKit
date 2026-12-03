import { randomUUID } from 'node:crypto'
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process'
import { lstat } from 'node:fs/promises'
import path from 'node:path'
import type { AgentProfile } from '../../shared/agent-profile.js'
import type { ToolRouterCallerSecretSummary } from '../../shared/tool-router.js'
import { ToolRouterCallerSecretStore } from '../security/tool-router-caller-secret-store.js'

const MAX_STDOUT_BYTES = 64 * 1024
const MAX_STDERR_BYTES = 8 * 1024
const DEFAULT_TIMEOUT_MS = 15_000
const CALLER_TOKEN_PATTERN = /^mcpwtr_[A-Za-z0-9_-]{43}$/
const CALLER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/

export interface ToolRouterCallerCreated {
  callerId: string
  allowedTools: string[]
  createdAt: string
  token: string
}

export interface ToolRouterCallerAdmin {
  create(input: { callerId: string; allowedTools: string[] }): Promise<ToolRouterCallerCreated>
  revoke(callerId: string): Promise<void>
}

export interface ToolRouterCallerCliOptions {
  entryPath: string
  getDataRoot(): string | null
  executablePath?: string
  spawnImpl?: typeof nodeSpawn
  timeoutMs?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateToolNames(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 2_048
    || !value.every(tool => typeof tool === 'string' && tool.trim().length > 0
      && tool.length <= 256 && !tool.includes(','))) {
    throw new Error('Tool Router caller allowlist returned by the CLI is invalid.')
  }
  return [...new Set(value as string[])].sort()
}

/** Invokes only the packaged Tool Router caller-admin CLI; no shell or token arguments are used. */
export class ToolRouterCallerCli implements ToolRouterCallerAdmin {
  private readonly executablePath: string
  private readonly spawnImpl: typeof nodeSpawn
  private readonly timeoutMs: number

  constructor(private readonly options: ToolRouterCallerCliOptions) {
    if (!path.isAbsolute(options.entryPath) || options.entryPath.length > 4_096) {
      throw new Error('Tool Router caller CLI entrypoint path is invalid.')
    }
    this.executablePath = options.executablePath ?? process.execPath
    this.spawnImpl = options.spawnImpl ?? nodeSpawn
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    if (!path.isAbsolute(this.executablePath)
      || !Number.isInteger(this.timeoutMs) || this.timeoutMs < 1_000 || this.timeoutMs > 60_000) {
      throw new Error('Tool Router caller CLI process configuration is invalid.')
    }
  }

  async create(input: { callerId: string; allowedTools: string[] }): Promise<ToolRouterCallerCreated> {
    if (!input || typeof input.callerId !== 'string' || !CALLER_ID_PATTERN.test(input.callerId)
      || !Array.isArray(input.allowedTools) || input.allowedTools.length === 0
      || input.allowedTools.length > 2_048
      || input.allowedTools.some(tool => typeof tool !== 'string' || !tool.trim()
        || tool.length > 256 || tool.includes(','))) {
      throw new Error('Tool Router caller provisioning request is invalid.')
    }
    const allowedTools = [...new Set(input.allowedTools.map(tool => tool.trim()))].sort()
    const output = await this.run([
      'caller', 'create',
      '--id', input.callerId,
      '--tools', allowedTools.join(','),
    ])
    let parsed: unknown
    try {
      parsed = JSON.parse(output)
    } catch {
      throw new Error('Tool Router caller CLI returned an invalid response.')
    }
    if (!isRecord(parsed) || parsed.callerId !== input.callerId
      || typeof parsed.token !== 'string' || !CALLER_TOKEN_PATTERN.test(parsed.token)
      || typeof parsed.createdAt !== 'string' || !Number.isFinite(Date.parse(parsed.createdAt))) {
      throw new Error('Tool Router caller CLI returned an incomplete provisioning result.')
    }
    const returnedTools = validateToolNames(parsed.allowedTools)
    if (JSON.stringify(returnedTools) !== JSON.stringify(allowedTools)) {
      throw new Error('Tool Router caller CLI returned an unexpected tool allowlist.')
    }
    return {
      callerId: input.callerId,
      allowedTools,
      createdAt: parsed.createdAt,
      token: parsed.token,
    }
  }

  async revoke(callerId: string): Promise<void> {
    if (typeof callerId !== 'string' || !CALLER_ID_PATTERN.test(callerId)) {
      throw new Error('Tool Router caller ID is invalid.')
    }
    const output = await this.run(['caller', 'revoke', callerId])
    let parsed: unknown
    try {
      parsed = JSON.parse(output)
    } catch {
      throw new Error('Tool Router caller CLI returned an invalid revocation response.')
    }
    if (!isRecord(parsed) || !isRecord(parsed.caller) || parsed.caller.callerId !== callerId
      || typeof parsed.caller.revokedAt !== 'string') {
      throw new Error('Tool Router caller CLI did not confirm revocation.')
    }
  }

  private async run(args: string[]): Promise<string> {
    let entryStat
    try {
      entryStat = await lstat(this.options.entryPath)
    } catch {
      throw new Error('Packaged MCPWorkers Tool Router caller CLI is unavailable.')
    }
    if (!entryStat.isFile() || entryStat.isSymbolicLink()) {
      throw new Error('Packaged MCPWorkers Tool Router caller CLI path is unsafe.')
    }
    const dataRoot = this.options.getDataRoot()
    if (!dataRoot || !path.isAbsolute(dataRoot) || dataRoot.length > 4_096) {
      throw new Error('Configure a valid MCPWorkers data directory before provisioning Tool Router callers.')
    }

    return await new Promise<string>((resolve, reject) => {
      let child: ChildProcess
      try {
        child = this.spawnImpl(this.executablePath, [this.options.entryPath, ...args], {
          cwd: path.dirname(this.options.entryPath),
          windowsHide: true,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            SystemRoot: process.env.SystemRoot,
            WINDIR: process.env.WINDIR,
            PATH: process.env.PATH,
            TEMP: process.env.TEMP,
            TMP: process.env.TMP,
            ELECTRON_RUN_AS_NODE: '1',
            MCPWORKERS_DATA_ROOT: dataRoot,
          },
        })
      } catch {
        reject(new Error('Could not start the MCPWorkers Tool Router caller CLI.'))
        return
      }

      let stdout = ''
      let stderrBytes = 0
      let settled = false
      const timeoutRef: { current?: NodeJS.Timeout } = {}
      const finish = (error?: Error, output?: string) => {
        if (settled) return
        settled = true
        if (timeoutRef.current) clearTimeout(timeoutRef.current)
        if (error) reject(error)
        else resolve(output ?? '')
      }
      const terminate = () => {
        child.kill()
      }

      child.stdout?.on('data', (chunk: Buffer | string) => {
        stdout += chunk.toString()
        if (Buffer.byteLength(stdout, 'utf8') > MAX_STDOUT_BYTES) {
          terminate()
          finish(new Error('Tool Router caller CLI response exceeded its size limit.'))
        }
      })
      child.stderr?.on('data', (chunk: Buffer | string) => {
        stderrBytes += Buffer.byteLength(chunk.toString(), 'utf8')
        if (stderrBytes > MAX_STDERR_BYTES) {
          terminate()
          finish(new Error('Tool Router caller CLI diagnostic output exceeded its size limit.'))
        }
      })
      child.once('error', () => finish(new Error('MCPWorkers Tool Router caller CLI process failed.')))
      child.once('close', (code) => {
        if (code !== 0) finish(new Error('MCPWorkers Tool Router caller CLI did not complete successfully.'))
        else finish(undefined, stdout)
      })
      timeoutRef.current = setTimeout(() => {
        terminate()
        finish(new Error('MCPWorkers Tool Router caller CLI timed out.'))
      }, this.timeoutMs)
      timeoutRef.current.unref()
    })
  }
}

export class ToolRouterCallerProvisioner {
  constructor(
    private readonly admin: ToolRouterCallerAdmin,
    private readonly secrets: ToolRouterCallerSecretStore,
  ) {}

  async provision(profile: AgentProfile): Promise<ToolRouterCallerSecretSummary> {
    if (!profile.allowedModes.includes('code') || !profile.toolRouterCallerSecretRefId
      || profile.workerPermissions.length === 0) {
      throw new Error('Only a Code Mode Agent Profile with explicit Worker permissions can provision a Tool Router caller.')
    }
    const allowedTools = [...new Set(profile.workerPermissions.flatMap(worker =>
      worker.tools
        .filter(tool => tool.access === 'read-only')
        .map(tool => worker.workerId + '__' + tool.name),
    ))].sort()
    if (allowedTools.length === 0) {
      throw new Error('Agent Profile has no read-only Worker tools available for the initial Tool Router caller policy.')
    }

    const existing = await this.secrets.get(profile.toolRouterCallerSecretRefId)
    if (existing) {
      if (JSON.stringify(existing.allowedTools) !== JSON.stringify(allowedTools)) {
        throw new Error('This Agent Profile caller already exists with a different policy. Revoke it before provisioning updated permissions.')
      }
      return existing
    }

    const callerId = 'devkit-profile-' + profile.id + '-' + randomUUID()
    let created: ToolRouterCallerCreated | undefined
    try {
      created = await this.admin.create({ callerId, allowedTools })
      if (created.callerId !== callerId || !CALLER_TOKEN_PATTERN.test(created.token)
        || JSON.stringify([...created.allowedTools].sort()) !== JSON.stringify(allowedTools)) {
        throw new Error('Tool Router caller creation returned an unexpected identity or policy.')
      }
      return await this.secrets.save({
        secretRefId: profile.toolRouterCallerSecretRefId,
        callerId,
        token: created.token,
        allowedTools,
      })
    } catch (error) {
      try {
        await this.admin.revoke(callerId)
      } catch {
        throw new Error('Caller provisioning failed and automatic cleanup could not be confirmed. Revoke Tool Router caller ' + callerId + ' before retrying.')
      }
      throw error
    } finally {
      if (created) created.token = ''
    }
  }

  async revoke(secretRefId: string): Promise<boolean> {
    const existing = await this.secrets.get(secretRefId)
    if (!existing) return false
    await this.admin.revoke(existing.callerId)
    await this.secrets.delete(secretRefId)
    return true
  }

  /** Main-process-only resolver for the future Aggregator bridge. Never expose through Renderer IPC. */
  async resolveForAggregator(secretRefId: string): Promise<string> {
    return await this.secrets.resolve(secretRefId)
  }

  async getSummary(secretRefId: string): Promise<ToolRouterCallerSecretSummary | null> {
    return await this.secrets.get(secretRefId)
  }
}
