import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { createInterface, type Interface as ReadLineInterface } from 'node:readline'
import path from 'node:path'

const PIPE_PREFIX = '\\\\.\\pipe\\'
const PIPE_NAMESPACE = 'devkit-mcpworkers-tool-router-unlock-'
const MAX_MESSAGE_BYTES = 8 * 1024
const MAX_PASSWORD_BYTES = 4 * 1024
const HELPER_READY_TIMEOUT_MS = 10_000
const MAX_CAPABILITY_TTL_MS = 30_000

export interface ToolRouterUnlockBroker {
  readonly path: string
  readonly capability: string
  bindRouterPid(pid: number): Promise<void>
  close(): Promise<void>
}

export interface ToolRouterUnlockBrokerOptions {
  helperPath: string
  promptForPassword(): Promise<string>
  pipePath?: string
  capability?: string
  spawnImpl?: typeof nodeSpawn
  capabilityTtlMs?: number
}

function writeResponse(child: ChildProcess, payload: Record<string, unknown>): void {
  if (!child.stdin || child.stdin.destroyed) return
  const serialized = JSON.stringify(payload) + '\n'
  if (Buffer.byteLength(serialized, 'utf8') > MAX_MESSAGE_BYTES) return
  const bytes = Buffer.from(serialized, 'utf8')
  child.stdin.write(bytes, () => bytes.fill(0))
}

export async function createMcpWorkersToolRouterUnlockBroker(
  options: ToolRouterUnlockBrokerOptions,
): Promise<ToolRouterUnlockBroker> {
  if (process.platform !== 'win32') {
    throw new Error('MCPWorkers Tool Router unlock handoff is supported only on Windows.')
  }
  if (!path.isAbsolute(options.helperPath) || options.helperPath.length > 4_096) {
    throw new Error('MCPWorkers Tool Router unlock helper path is invalid.')
  }
  const capabilityTtlMs = options.capabilityTtlMs ?? MAX_CAPABILITY_TTL_MS
  if (!Number.isSafeInteger(capabilityTtlMs) || capabilityTtlMs <= 0 || capabilityTtlMs > MAX_CAPABILITY_TTL_MS) {
    throw new Error('MCPWorkers Tool Router unlock capability TTL is invalid.')
  }

  const pipePath = options.pipePath ?? PIPE_PREFIX + PIPE_NAMESPACE + randomUUID()
  if (!pipePath.startsWith(PIPE_PREFIX + PIPE_NAMESPACE) || pipePath.length > 240
    || /[\r\n\0]/u.test(pipePath)) {
    throw new Error('MCPWorkers Tool Router unlock pipe path is outside the DevKit session namespace.')
  }
  const pipeName = pipePath.slice(PIPE_PREFIX.length)
  const capability = options.capability ?? randomBytes(32).toString('hex')
  if (!/^[a-f0-9]{64}$/iu.test(capability)) {
    throw new Error('MCPWorkers Tool Router unlock capability is invalid.')
  }

  const spawnImpl = options.spawnImpl ?? nodeSpawn
  let child: ChildProcess | undefined
  let lines: ReadLineInterface | undefined
  let routerPid: number | null = null
  let closed = false
  let ready = false
  let requestHandled = false
  let readyReject: ((error: Error) => void) | undefined
  let capabilityExpiresAtUnixMs = 0

  const startHelper = async (pid: number): Promise<void> => {
    if (child) throw new Error('MCPWorkers Tool Router unlock helper is already running.')
    routerPid = pid
    capabilityExpiresAtUnixMs = Date.now() + capabilityTtlMs
    child = spawnImpl(options.helperPath, [pipeName, String(pid)], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    if (!child.stdout || !child.stdin) {
      throw new Error('MCPWorkers Tool Router unlock helper could not open its control channel.')
    }
    child.stdin.write(JSON.stringify({ type: 'init', capability, expiresAtUnixMs: capabilityExpiresAtUnixMs }) + '\n')

    lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    let readyResolve!: () => void
    const readyPromise = new Promise<void>((resolve, reject) => {
      readyResolve = resolve
      readyReject = reject
    })

    lines.on('line', line => {
      if (!ready) {
        if (line === 'READY') {
          ready = true
          readyResolve()
          readyReject = undefined
          return
        }
        readyReject?.(new Error('MCPWorkers Tool Router unlock helper failed to initialize.'))
        return
      }

      void (async () => {
        let requestId: string | undefined
        try {
          if (Buffer.byteLength(line, 'utf8') > MAX_MESSAGE_BYTES) {
            throw new Error('Unlock request exceeds the supported size limit.')
          }
          const parsed: unknown = JSON.parse(line)
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Unlock request is invalid.')
          }
          const request = parsed as Record<string, unknown>
          requestId = typeof request.requestId === 'string' ? request.requestId : undefined
          if (request.type !== 'unlock-request'
            || !requestId || !/^[0-9a-f-]{36}$/iu.test(requestId)
            || routerPid === null || request.clientPid !== routerPid
            || request.workerId !== 'mcpworkers-manager'
            || request.credentialId !== 'tool-router-manager-read'
            || requestHandled || Date.now() >= capabilityExpiresAtUnixMs) {
            throw new Error('The Tool Router process is not authorized to request KeePassXC unlock.')
          }
          requestHandled = true
          let password = await options.promptForPassword()
          if (typeof password !== 'string' || !password
            || Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES
            || /[\r\n\0]/u.test(password)) {
            password = ''
            throw new Error('KeePassXC unlock response is invalid.')
          }
          writeResponse(child!, {
            type: 'unlock-response',
            requestId,
            ok: true,
            password,
          })
          password = ''
        } catch {
          writeResponse(child!, {
            type: 'unlock-response',
            requestId: requestId ?? null,
            ok: false,
            password: null,
            error: 'KeePassXC unlock was cancelled or unavailable.',
          })
        }
      })()
    })

    child.once('error', () => readyReject?.(new Error('MCPWorkers Tool Router unlock helper could not be started.')))
    child.once('exit', code => {
      if (!ready) readyReject?.(new Error('MCPWorkers Tool Router unlock helper exited before becoming ready.'))
      if (code !== 0 && !closed) {
        readyReject?.(new Error('MCPWorkers Tool Router unlock helper stopped unexpectedly.'))
      }
    })

    const timeout = setTimeout(() => {
      readyReject?.(new Error('MCPWorkers Tool Router unlock helper readiness timed out.'))
    }, HELPER_READY_TIMEOUT_MS)
    try {
      await readyPromise
    } finally {
      clearTimeout(timeout)
    }
  }

  return {
    path: pipePath,
    capability,
    async bindRouterPid(pid) {
      if (closed) throw new Error('MCPWorkers Tool Router unlock broker is closed.')
      if (!Number.isSafeInteger(pid) || pid <= 0) {
        throw new Error('MCPWorkers Tool Router process ID is invalid.')
      }
      await startHelper(pid)
    },
    async close() {
      if (closed) return
      closed = true
      lines?.close()
      if (!child || child.exitCode !== null) return
      await new Promise<void>(resolve => {
        const timeout = setTimeout(() => {
          child?.kill()
          resolve()
        }, 2_000)
        child?.once('exit', () => {
          clearTimeout(timeout)
          resolve()
        })
        child?.kill()
      })
    },
  }
}
