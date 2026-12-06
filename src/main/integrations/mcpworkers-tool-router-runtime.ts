import fs from 'node:fs/promises'
import path from 'node:path'
import net, { type Server, type Socket } from 'node:net'
import { randomUUID } from 'node:crypto'
import type { McpWorkersToolRouterUnlockHandoff } from './mcpworkers-tool-router-unlock-handoff.js'
import type { ProcessObservation, ServiceDefinition } from '../core/contracts.js'
import type { ProcessLaunchSpec, ProcessManager } from '../core/process-manager.js'
import type { McpWorkersClient } from './mcpworkers-client.js'
import type { McpWorkersManagerRuntimeConfigStore } from './mcpworkers-manager-config.js'

export const MCPWORKERS_TOOL_ROUTER_SERVICE: ServiceDefinition = {
  id: 'mcpworkers-tool-router',
  name: 'MCPWorkers Tool Router',
  version: '1.0.0',
  adapterId: 'mcpworkers.tool-router',
  owner: { kind: 'managed', resourceId: 'mcpworkers-tool-router' },
  capabilities: ['status', 'health', 'start', 'stop'],
  platforms: ['win32'],
  dependencies: [{ serviceId: 'mcpworkers-manager', required: true, capability: 'health' }],
  readinessProbe: {
    type: 'http',
    url: 'http://127.0.0.1:43128/healthz',
    timeoutMs: 2_500,
    expectedStatusCodes: [200],
  },
  config: {},
}

export type McpWorkersToolRouterRuntimeState =
  | { state: 'managed'; ownership: 'devkit'; pid?: number; detail: string }
  | { state: 'unavailable'; ownership: 'none'; detail: string }
  | { state: 'blocked'; ownership: 'none'; detail: string }

export interface ToolRouterShutdownPipeServer {
  readonly path: string
  waitForConnection(timeoutMs: number): Promise<void>
  requestShutdown(): Promise<void>
  close(): Promise<void>
}

export interface McpWorkersToolRouterRuntimeOptions {
  processManager: Pick<ProcessManager, 'start' | 'stop' | 'getObservation'>
  managerClient: Pick<McpWorkersClient, 'getHealth'>
  managerConfig: Pick<McpWorkersManagerRuntimeConfigStore, 'getDataRoot'>
  resolveLaunchSpec: (dataRoot: string, shutdownPipePath: string, unlockPipePath?: string) => Promise<ProcessLaunchSpec | null>
  createShutdownPipe?: () => Promise<ToolRouterShutdownPipeServer>
  createUnlockHandoff?: () => Promise<McpWorkersToolRouterUnlockHandoff>
  consumeKeePassXCUnlockPassword?: () => Buffer
  readinessTimeoutMs?: number
  readinessPollIntervalMs?: number
  shutdownTimeoutMs?: number
  fetchImpl?: typeof fetch
  now?: () => number
  delay?: (ms: number) => Promise<void>
}

const ROUTER_HEALTH_URL = 'http://127.0.0.1:43128/healthz'
const MAX_PIPE_MESSAGE_BYTES = 32

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export async function createMcpWorkersToolRouterShutdownPipeServer(): Promise<ToolRouterShutdownPipeServer> {
  if (process.platform !== 'win32') {
    throw new Error('MCPWorkers Tool Router Runtime sidecar is currently supported only on Windows.')
  }

  const pipePath = '\\\\.\\pipe\\devkit-mcpworkers-tool-router-' + randomUUID()
  const server: Server = net.createServer()
  let socket: Socket | undefined
  let ready = false
  let closed = false
  let readyResolve: (() => void) | undefined
  let readyReject: ((error: Error) => void) | undefined
  let readyPromise: Promise<void> | undefined
  let readyTimer: NodeJS.Timeout | undefined

  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
    server.listen(pipePath)
  })

  server.on('error', () => {
    if (!ready) readyReject?.(new Error('Tool Router shutdown channel failed.'))
  })

  server.on('connection', candidate => {
    if (socket || closed) {
      candidate.destroy()
      return
    }
    socket = candidate
    candidate.setEncoding('utf8')
    let buffer = ''
    candidate.on('data', (chunk: string) => {
      buffer += chunk
      if (Buffer.byteLength(buffer, 'utf8') > MAX_PIPE_MESSAGE_BYTES) {
        readyReject?.(new Error('Tool Router sent an oversized shutdown handshake.'))
        candidate.destroy()
        return
      }
      const newlineIndex = buffer.indexOf('\n')
      if (newlineIndex < 0) return
      if (newlineIndex !== buffer.length - 1 || buffer !== 'READY\n') {
        readyReject?.(new Error('Tool Router sent an invalid shutdown handshake.'))
        candidate.destroy()
        return
      }
      ready = true
      readyResolve?.()
    })
    candidate.on('end', () => {
      if (!ready) readyReject?.(new Error('Tool Router disconnected before its shutdown handshake.'))
    })
    candidate.on('error', () => {
      if (!ready) readyReject?.(new Error('Tool Router shutdown handshake failed.'))
    })
  })

  return {
    path: pipePath,
    waitForConnection(timeoutMs) {
      if (ready) return Promise.resolve()
      if (closed) return Promise.reject(new Error('DevKit closed the Tool Router shutdown channel before its handshake.'))
      if (!readyPromise) {
        readyPromise = new Promise<void>((resolve, reject) => {
          readyTimer = setTimeout(() => {
            readyReject?.(new Error('Tool Router did not connect to the DevKit shutdown channel.'))
          }, timeoutMs)
          readyResolve = () => {
            if (readyTimer) clearTimeout(readyTimer)
            readyTimer = undefined
            resolve()
          }
          readyReject = error => {
            if (readyTimer) clearTimeout(readyTimer)
            readyTimer = undefined
            reject(error)
          }
        })
      }
      return readyPromise
    },
    async requestShutdown() {
      if (!ready || !socket || socket.destroyed || !socket.writable) {
        throw new Error('Tool Router shutdown channel is not connected.')
      }
      await new Promise<void>((resolve, reject) => {
        socket!.write('shutdown\n', error => {
          if (error) reject(error)
          else {
            socket!.end()
            resolve()
          }
        })
      })
    },
    async close() {
      if (closed) return
      closed = true
      if (!ready) readyReject?.(new Error('DevKit closed the Tool Router shutdown channel before its handshake.'))
      socket?.destroy()
      await new Promise<void>(resolve => {
        if (!server.listening) return resolve()
        server.close(() => resolve())
      })
    },
  }
}

async function validateExistingDataRoot(value: string): Promise<string> {
  if (!path.isAbsolute(value) || value.length > 4_096 || value.includes('\0')) {
    throw new Error('Select an existing MCPWorkers data directory before starting Tool Router.')
  }
  const root = path.resolve(value)
  const rootStat = await fs.lstat(root)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('The configured MCPWorkers data directory is missing or unsafe.')
  }
  const registryDirectory = path.join(root, 'registry')
  const registryPath = path.join(registryDirectory, 'registry.json')
  const [registryDirectoryStat, registryStat] = await Promise.all([
    fs.lstat(registryDirectory).catch(() => null),
    fs.lstat(registryPath).catch(() => null),
  ])
  if (!registryDirectoryStat?.isDirectory() || registryDirectoryStat.isSymbolicLink()
    || !registryStat?.isFile() || registryStat.isSymbolicLink()) {
    throw new Error('The configured MCPWorkers data directory is not an existing validated Manager store.')
  }
  const authDirectory = path.join(root, 'auth')
  const authToken = path.join(authDirectory, 'daemon.token')
  const [authDirectoryStat, authTokenStat] = await Promise.all([
    fs.lstat(authDirectory).catch(() => null),
    fs.lstat(authToken).catch(() => null),
  ])
  if ((authDirectoryStat && (!authDirectoryStat.isDirectory() || authDirectoryStat.isSymbolicLink()))
    || (authTokenStat && (!authTokenStat.isFile() || authTokenStat.isSymbolicLink()))) {
    throw new Error('The configured MCPWorkers authentication directory contains an unsafe path.')
  }
  return root
}

export class McpWorkersToolRouterRuntime {
  private readonly processManager: McpWorkersToolRouterRuntimeOptions['processManager']
  private readonly managerClient: McpWorkersToolRouterRuntimeOptions['managerClient']
  private readonly managerConfig: McpWorkersToolRouterRuntimeOptions['managerConfig']
  private readonly resolveLaunchSpec: McpWorkersToolRouterRuntimeOptions['resolveLaunchSpec']
  private readonly createShutdownPipe: () => Promise<ToolRouterShutdownPipeServer>
  private readonly createUnlockHandoff?: () => Promise<McpWorkersToolRouterUnlockHandoff>
  private readonly consumeKeePassXCUnlockPassword?: () => Buffer
  private unlockHandoff?: McpWorkersToolRouterUnlockHandoff
  private readonly readinessTimeoutMs: number
  private readonly readinessPollIntervalMs: number
  private readonly shutdownTimeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly delay: (ms: number) => Promise<void>
  private state: McpWorkersToolRouterRuntimeState = {
    state: 'unavailable',
    ownership: 'none',
    detail: 'MCPWorkers Tool Router has not been started by this DevKit session.',
  }
  private shutdownPipe?: ToolRouterShutdownPipeServer
  private startedByThisSession = false
  private startPromise?: Promise<McpWorkersToolRouterRuntimeState>
  private shutdownPromise?: Promise<McpWorkersToolRouterRuntimeState>

  constructor(options: McpWorkersToolRouterRuntimeOptions) {
    this.processManager = options.processManager
    this.managerClient = options.managerClient
    this.managerConfig = options.managerConfig
    this.resolveLaunchSpec = options.resolveLaunchSpec
    this.createShutdownPipe = options.createShutdownPipe ?? createMcpWorkersToolRouterShutdownPipeServer
    this.createUnlockHandoff = options.createUnlockHandoff
    this.consumeKeePassXCUnlockPassword = options.consumeKeePassXCUnlockPassword
    this.readinessTimeoutMs = Math.max(1_000, options.readinessTimeoutMs ?? 15_000)
    this.readinessPollIntervalMs = Math.max(25, options.readinessPollIntervalMs ?? 250)
    this.shutdownTimeoutMs = Math.max(500, options.shutdownTimeoutMs ?? 8_000)
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.delay = options.delay ?? wait
  }
  getState(): McpWorkersToolRouterRuntimeState {
    return this.state
  }

  async checkHealth(): Promise<{ state: 'pass' | 'fail' | 'unknown'; detail: string }> {
    const current = await this.refreshState()
    if (current.state === 'blocked') {
      return { state: 'unknown', detail: current.detail }
    }
    if (current.state !== 'managed' || !this.startedByThisSession) {
      return { state: 'fail', detail: 'DevKit does not currently own a ready Tool Router process.' }
    }
    if (await this.probeRouter()) {
      return { state: 'pass', detail: 'DevKit-owned Tool Router passed its loopback health check.' }
    }
    return { state: 'fail', detail: 'DevKit-owned Tool Router is running but its loopback health check is unavailable.' }
  }

  async refreshState(): Promise<McpWorkersToolRouterRuntimeState> {
    const observation = await this.processManager.getObservation(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
    if (this.startedByThisSession) {
      if (observation.state === 'present' && observation.identityVerified) {
        this.state = {
          state: 'managed',
          ownership: 'devkit',
          ...(observation.pid ? { pid: observation.pid } : {}),
          detail: 'Tool Router was started by this DevKit session and remains process-owned.',
        }
        return this.state
      }
      if (observation.state === 'unobservable' || (observation.state === 'present' && !observation.identityVerified)) {
        this.state = {
          state: 'blocked',
          ownership: 'none',
          detail: 'Tool Router process ownership can no longer be verified; DevKit will not terminate it.',
        }
        return this.state
      }
      this.startedByThisSession = false
      await this.shutdownPipe?.close()
      this.shutdownPipe = undefined
    }

    if (observation.state === 'unobservable' || observation.state === 'present') {
      this.state = {
        state: 'blocked',
        ownership: 'none',
        detail: 'A Tool Router process exists but is not owned by this DevKit session. It will not be adopted or terminated.',
      }
      return this.state
    }

    if (await this.probeRouter()) {
      this.state = {
        state: 'blocked',
        ownership: 'none',
        detail: 'The Tool Router loopback endpoint is occupied by an unverified process. DevKit will not attach to or terminate it.',
      }
      return this.state
    }

    this.state = {
      state: 'unavailable',
      ownership: 'none',
      detail: 'No DevKit-owned Tool Router process is running.',
    }
    return this.state
  }

  async getProcessObservation(): Promise<ProcessObservation> {
    const observation = await this.processManager.getObservation(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
    if (this.startedByThisSession) {
      if (observation.state === 'present' && observation.identityVerified) {
        return { ...observation, ownership: 'managed' }
      }
      if (observation.state === 'unobservable' || observation.state === 'present') {
        return { ...observation, ownership: 'unknown', identityVerified: false }
      }
      this.startedByThisSession = false
      await this.shutdownPipe?.close()
      this.shutdownPipe = undefined
    }
    if (observation.state === 'unobservable' || observation.state === 'present') {
      return { ...observation, ownership: 'unknown', identityVerified: false }
    }
    if (await this.probeRouter()) {
      return {
        state: 'present',
        observedAt: new Date().toISOString(),
        identityVerified: false,
        ownership: 'external',
      }
    }
    return observation
  }

  start(): Promise<McpWorkersToolRouterRuntimeState> {
    if (this.startPromise) return this.startPromise
    this.startPromise = this.startInternal().finally(() => {
      this.startPromise = undefined
    })
    return this.startPromise
  }

  private async startInternal(): Promise<McpWorkersToolRouterRuntimeState> {
    const current = await this.refreshState()
    if (current.state !== 'unavailable') return current

    const dataRootValue = this.managerConfig.getDataRoot()
    if (!dataRootValue) {
      this.state = {
        state: 'unavailable',
        ownership: 'none',
        detail: 'Select the existing MCPWorkers data directory before starting Tool Router.',
      }
      return this.state
    }

    const dataRoot = await validateExistingDataRoot(dataRootValue)
    const managerHealth = await this.managerClient.getHealth()
    if (managerHealth.state !== 'reachable') {
      this.state = {
        state: 'unavailable',
        ownership: 'none',
        detail: managerHealth.detail || 'A compatible authenticated MCPWorkers Manager must be ready before Tool Router starts.',
      }
      return this.state
    }

    const pipe = await this.createShutdownPipe()
    this.shutdownPipe = pipe
    let unlockHandoff: McpWorkersToolRouterUnlockHandoff | undefined
    let unlockPassword: Buffer | undefined
    try {
      if (!this.createUnlockHandoff || !this.consumeKeePassXCUnlockPassword) {
        throw new Error('KeePassXC unlock handoff is not configured for the packaged Tool Router.')
      }
      unlockHandoff = await this.createUnlockHandoff()
      this.unlockHandoff = unlockHandoff
      unlockPassword = this.consumeKeePassXCUnlockPassword()
      const launchSpec = await this.resolveLaunchSpec(dataRoot, pipe.path, unlockHandoff.pipePath)
      if (!launchSpec) throw new Error('The packaged MCPWorkers Tool Router service entrypoint is unavailable.')
      const process = await this.processManager.start(MCPWORKERS_TOOL_ROUTER_SERVICE, launchSpec)
      this.startedByThisSession = true
      const observation = await this.processManager.getObservation(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
      const routerPid = observation.state === 'present' && observation.identityVerified
        ? observation.pid ?? process.pid
        : undefined
      if (!routerPid) throw new Error('Tool Router process identity could not be verified for KeePassXC unlock handoff.')
      await unlockHandoff.complete(routerPid, unlockPassword)
      unlockPassword = undefined
      await Promise.all([
        pipe.waitForConnection(this.readinessTimeoutMs),
        this.waitForReadiness(),
      ])
      const readyObservation = await this.processManager.getObservation(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
      if (readyObservation.state !== 'present' || !readyObservation.identityVerified) {
        throw new Error('Tool Router process ownership could not be verified after startup.')
      }
      this.state = {
        state: 'managed',
        ownership: 'devkit',
        ...(readyObservation.pid ? { pid: readyObservation.pid } : {}),
        detail: 'DevKit-owned Tool Router passed its KeePassXC unlock, shutdown handshake and loopback readiness checks.',
      }
      return this.state
    } catch (error) {
      unlockPassword?.fill(0)
      await this.stopOwnedProcess()
      await unlockHandoff?.close().catch(() => undefined)
      this.unlockHandoff = undefined
      if (this.state.state !== 'blocked') {
        this.state = {
          state: 'unavailable',
          ownership: 'none',
          detail: error instanceof Error ? error.message : 'Tool Router startup failed.',
        }
      }
      return this.state
    }
  }

  private async waitForReadiness(): Promise<void> {
    const deadline = this.now() + this.readinessTimeoutMs
    while (this.now() < deadline) {
      if (await this.probeRouter()) return
      const observation = await this.processManager.getObservation(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
      if (observation.state === 'exited') {
        throw new Error('Tool Router exited before its HTTP health endpoint became ready.')
      }
      if (observation.state === 'unobservable') {
        throw new Error('Tool Router process ownership became unobservable during startup.')
      }
      await this.delay(this.readinessPollIntervalMs)
    }
    throw new Error('Tool Router did not become ready within ' + this.readinessTimeoutMs + ' ms.')
  }

  shutdown(): Promise<McpWorkersToolRouterRuntimeState> {
    if (this.shutdownPromise) return this.shutdownPromise
    this.shutdownPromise = this.shutdownInternal().finally(() => {
      this.shutdownPromise = undefined
    })
    return this.shutdownPromise
  }

  private async shutdownInternal(): Promise<McpWorkersToolRouterRuntimeState> {
    const startup = this.startPromise
    if (startup) await startup.catch(() => undefined)
    await this.refreshState()
    if (!this.startedByThisSession) {
      await this.shutdownPipe?.close()
      this.shutdownPipe = undefined
      await this.unlockHandoff?.close()
      this.unlockHandoff = undefined
      return this.state
    }

    try {
      await this.shutdownPipe?.requestShutdown()
    } catch {
      // Bounded process observation decides whether verified fallback termination is needed.
    }

    const deadline = this.now() + this.shutdownTimeoutMs
    let observation = await this.processManager.getObservation(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
    while (observation.state === 'present' && this.now() < deadline) {
      await this.delay(this.readinessPollIntervalMs)
      observation = await this.processManager.getObservation(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
    }

    if (observation.state === 'present' && observation.identityVerified) {
      const stopped = await this.processManager.stop(MCPWORKERS_TOOL_ROUTER_SERVICE)
      if (stopped.state === 'present' || stopped.state === 'unobservable') {
        this.state = {
          state: 'blocked',
          ownership: 'none',
          detail: 'Tool Router termination was not confirmed; DevKit will not report the service as stopped.',
        }
        await this.shutdownPipe?.close()
        this.shutdownPipe = undefined
        this.startedByThisSession = false
        return this.state
      }
    } else if (observation.state === 'unobservable' || observation.state === 'present') {
      this.state = {
        state: 'blocked',
        ownership: 'none',
        detail: 'Tool Router process ownership could not be verified at shutdown; DevKit left it untouched.',
      }
      await this.shutdownPipe?.close()
      this.shutdownPipe = undefined
      this.startedByThisSession = false
      return this.state
    }

    await this.shutdownPipe?.close()
    this.shutdownPipe = undefined
    await this.unlockHandoff?.close()
    this.unlockHandoff = undefined
    this.startedByThisSession = false
    this.state = {
      state: 'unavailable',
      ownership: 'none',
      detail: 'DevKit-owned Tool Router was shut down.',
    }
    return this.state
  }

  private async stopOwnedProcess(): Promise<void> {
    if (!this.startedByThisSession) {
      await this.shutdownPipe?.close()
      this.shutdownPipe = undefined
      return
    }
    try {
      await this.shutdownPipe?.requestShutdown()
    } catch {
      // Fall through to bounded process observation.
    }
    const deadline = this.now() + this.shutdownTimeoutMs
    let observation = await this.processManager.getObservation(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
    while (observation.state === 'present' && this.now() < deadline) {
      await this.delay(this.readinessPollIntervalMs)
      observation = await this.processManager.getObservation(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
    }
    if (observation.state === 'present' && observation.identityVerified) {
      const stopped = await this.processManager.stop(MCPWORKERS_TOOL_ROUTER_SERVICE)
      if (stopped.state === 'present' || stopped.state === 'unobservable') {
        this.state = {
          state: 'blocked',
          ownership: 'none',
          detail: 'Tool Router startup failed and termination could not be confirmed; DevKit left its process state blocked.',
        }
      }
    } else if (observation.state === 'unobservable' || observation.state === 'present') {
      this.state = {
        state: 'blocked',
        ownership: 'none',
        detail: 'Tool Router startup failed and process ownership became unobservable; DevKit did not terminate an unverified process.',
      }
    }
    await this.shutdownPipe?.close()
    this.shutdownPipe = undefined
    this.startedByThisSession = false
  }

  private async probeRouter(): Promise<boolean> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 1_000)
    try {
      const response = await this.fetchImpl(ROUTER_HEALTH_URL, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
      })
      return response.status === 200
    } catch {
      return false
    } finally {
      clearTimeout(timeout)
    }
  }
}
