import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { ProcessObservation } from '../core/contracts.js'
import type { ProcessLaunchSpec, ProcessManager } from '../core/process-manager.js'
import type { McpWorkersClient } from './mcpworkers-client.js'
import type { ToolRouterUnlockBroker } from './mcpworkers-tool-router-unlock-broker.js'
import {
  McpWorkersToolRouterRuntime,
  MCPWORKERS_TOOL_ROUTER_SERVICE,
  type ToolRouterShutdownPipeServer,
} from './mcpworkers-tool-router-runtime.js'


describe('McpWorkersToolRouterRuntime', () => {
  let temporaryRoot: string
  let observation: ProcessObservation
  let launchSpec: ProcessLaunchSpec
  let processManager: {
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
    getObservation: ReturnType<typeof vi.fn>
  }
  let pipe: ToolRouterShutdownPipeServer & {
    waitForConnection: ReturnType<typeof vi.fn>
    requestShutdown: ReturnType<typeof vi.fn>
    close: ReturnType<typeof vi.fn>
  }
  let unlockBroker: ToolRouterUnlockBroker & {
    bindRouterPid: ReturnType<typeof vi.fn>
    close: ReturnType<typeof vi.fn>
  }
  let managerClient: { getHealth: ReturnType<typeof vi.fn> }
  let fetchImpl: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-tool-router-runtime-'))
    await fs.mkdir(path.join(temporaryRoot, 'registry'))
    await fs.writeFile(path.join(temporaryRoot, 'registry', 'registry.json'), '{"schemaVersion":1,"definitions":[],"instances":[]}', 'utf8')

    observation = { state: 'absent', observedAt: new Date().toISOString(), identityVerified: true }
    launchSpec = {
      executablePath: process.execPath,
      args: ['service.mjs', 'serve'],
      workingDirectory: process.cwd(),
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        MCPWORKERS_DATA_ROOT: temporaryRoot,
        MCPWORKERS_API_URL: 'http://127.0.0.1:43127',
        MCPWORKERS_TOOL_ROUTER_PORT: '43128',
        DEVKIT_MCPWORKERS_TOOL_ROUTER_SHUTDOWN_PIPE: '\\\\.\\pipe\\fixture',
      },
    }
    processManager = {
      start: vi.fn(async (_service, spec) => {
        launchSpec = spec
        observation = {
          state: 'present',
          observedAt: new Date().toISOString(),
          pid: 4321,
          identityVerified: true,
        }
        return observation
      }),
      stop: vi.fn(async () => {
        observation = { state: 'exited', observedAt: new Date().toISOString(), pid: 4321, identityVerified: true, exitCode: 0 }
        return observation
      }),
      getObservation: vi.fn(async () => ({ ...observation })),
    }
    pipe = {
      path: '\\\\.\\pipe\\fixture',
      waitForConnection: vi.fn(async () => undefined),
      requestShutdown: vi.fn(async () => {
        observation = { state: 'exited', observedAt: new Date().toISOString(), pid: 4321, identityVerified: true, exitCode: 0 }
      }),
      close: vi.fn(async () => undefined),
    }
    unlockBroker = {
      path: String.raw`\\.\pipe\devkit-mcpworkers-tool-router-unlock-fixture`,
      capability: 'c'.repeat(64),
      bindRouterPid: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    }
    managerClient = {
      getHealth: vi.fn(async () => ({
        state: 'reachable',
        baseUrl: 'http://127.0.0.1:43127',
        apiVersion: 1,
        detail: 'Manager ready.',
      })),
    }
    fetchImpl = vi.fn(async () => new Response(null, { status: observation.state === 'present' ? 200 : 503 }))
  })

  afterEach(async () => {
    await fs.rm(temporaryRoot, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  function createRuntime(overrides: Partial<ConstructorParameters<typeof McpWorkersToolRouterRuntime>[0]> = {}) {
    return new McpWorkersToolRouterRuntime({
      processManager: processManager as unknown as Pick<ProcessManager, 'start' | 'stop' | 'getObservation'>,
      managerClient: managerClient as unknown as Pick<McpWorkersClient, 'getHealth'>,
      managerConfig: { getDataRoot: () => temporaryRoot },
      resolveLaunchSpec: vi.fn(async (_dataRoot, shutdownPipePath, unlockPipePath, unlockCapability) => ({
        ...launchSpec,
        env: {
          ...launchSpec.env,
          DEVKIT_MCPWORKERS_TOOL_ROUTER_SHUTDOWN_PIPE: shutdownPipePath,
          DEVKIT_MCPWORKERS_TOOL_ROUTER_UNLOCK_PIPE: unlockPipePath,
          DEVKIT_MCPWORKERS_TOOL_ROUTER_UNLOCK_CAPABILITY: unlockCapability,
        },
      })),
      createShutdownPipe: vi.fn(async () => pipe),
      createUnlockBroker: vi.fn(async () => unlockBroker),
      fetchImpl: fetchImpl as typeof fetch,
      readinessTimeoutMs: 500,
      readinessPollIntervalMs: 25,
      shutdownTimeoutMs: 500,
      ...overrides,
    })
  }

  it('starts only after Manager health, data-root validation, pipe handshake and Router readiness', async () => {
    const runtime = createRuntime()

    const state = await runtime.start()

    expect(state.state).toBe('managed')
    expect(state.ownership).toBe('devkit')
    expect(processManager.start).toHaveBeenCalledWith(MCPWORKERS_TOOL_ROUTER_SERVICE, expect.objectContaining({
      env: expect.objectContaining({
        MCPWORKERS_DATA_ROOT: temporaryRoot,
        MCPWORKERS_TOOL_ROUTER_PORT: '43128',
        DEVKIT_MCPWORKERS_TOOL_ROUTER_UNLOCK_PIPE: unlockBroker.path,
        DEVKIT_MCPWORKERS_TOOL_ROUTER_UNLOCK_CAPABILITY: unlockBroker.capability,
      }),
    }))
    expect(unlockBroker.bindRouterPid).toHaveBeenCalledWith(4321)
    expect(pipe.waitForConnection).toHaveBeenCalledWith(500)
    if (state.state !== 'managed') throw new Error('Expected managed Router state.')
    expect(state.pid).toBe(4321)
  })

  it('does not start without an existing Manager data root', async () => {
    const runtime = createRuntime({ managerConfig: { getDataRoot: () => null } })

    const state = await runtime.start()

    expect(state.state).toBe('unavailable')
    expect(processManager.start).not.toHaveBeenCalled()
    expect(managerClient.getHealth).not.toHaveBeenCalled()
  })

  it('does not start when Manager is unavailable or incompatible', async () => {
    managerClient.getHealth.mockResolvedValue({
      state: 'unavailable',
      baseUrl: 'http://127.0.0.1:43127',
      detail: 'Manager unavailable.',
    })
    const runtime = createRuntime()

    const state = await runtime.start()

    expect(state.state).toBe('unavailable')
    expect(processManager.start).not.toHaveBeenCalled()
    expect(pipe.waitForConnection).not.toHaveBeenCalled()
  })

  it('fails closed when the Router port is occupied by an external process', async () => {
    fetchImpl.mockResolvedValue(new Response(null, { status: 200 }))
    const runtime = createRuntime()

    const state = await runtime.start()

    expect(state.state).toBe('blocked')
    expect(state.detail).toContain('will not attach to or terminate it')
    expect(processManager.start).not.toHaveBeenCalled()
  })

  it('does not start when a previous process identity is unobservable', async () => {
    observation = {
      state: 'unobservable',
      observedAt: new Date().toISOString(),
      pid: 4321,
      identityVerified: false,
      ownership: 'unknown',
    }
    const runtime = createRuntime()

    const state = await runtime.start()

    expect(state.state).toBe('blocked')
    expect(processManager.start).not.toHaveBeenCalled()
  })

  it('shuts down through the pipe before using process-manager fallback', async () => {
    const runtime = createRuntime()
    fetchImpl.mockResolvedValue(new Response(null, { status: 503 }))

    await runtime.start()
    const state = await runtime.shutdown()

    expect(pipe.requestShutdown).toHaveBeenCalledOnce()
    expect(processManager.stop).not.toHaveBeenCalled()
    expect(unlockBroker.close).toHaveBeenCalledOnce()
    expect(state.state).toBe('unavailable')
  })

  it('uses verified ProcessManager termination when graceful shutdown does not exit', async () => {
    pipe.requestShutdown.mockRejectedValue(new Error('pipe disconnected'))
    let clock = 0
    const clockRuntime = createRuntime({
      now: () => clock,
      delay: async () => {
        clock += 500
      },
    })

    await clockRuntime.start()
    const state = await clockRuntime.shutdown()

    expect(processManager.stop).toHaveBeenCalledWith(MCPWORKERS_TOOL_ROUTER_SERVICE)
    expect(state.state).toBe('unavailable')
  })

  it('does not terminate a process after ownership becomes unobservable', async () => {
    const runtime = createRuntime()
    fetchImpl.mockResolvedValue(new Response(null, { status: 503 }))
    await runtime.start()
    observation = {
      state: 'unobservable',
      observedAt: new Date().toISOString(),
      pid: 4321,
      identityVerified: false,
      ownership: 'unknown',
    }
    pipe.requestShutdown.mockRejectedValue(new Error('shutdown ownership unavailable'))

    const state = await runtime.shutdown()

    expect(state.state).toBe('blocked')
    expect(processManager.stop).not.toHaveBeenCalled()
  })

  it('reports an external listener as unknown health rather than ready', async () => {
    fetchImpl.mockResolvedValue(new Response(null, { status: 200 }))
    const runtime = createRuntime()
    const health = await runtime.checkHealth()

    expect(health.state).toBe('unknown')
    expect(health.detail).toContain('unverified process')
  })
})
