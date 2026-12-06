import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMcpWorkersToolRouterUnlockBroker } from './mcpworkers-tool-router-unlock-broker.js'

const helperPath = path.join(process.cwd(), 'resources', 'native', 'DevKit.ToolRouterUnlockBroker.exe')
const clientScript = [
  "const net = require('node:net')",
  "const { randomUUID } = require('node:crypto')",
  "process.stdin.once('data', () => {",
  "  const socket = net.createConnection(process.env.DEVKIT_UNLOCK_PIPE)",
  "  let payload = ''",
  "  socket.setEncoding('utf8')",
  "  socket.once('connect', () => socket.write(JSON.stringify({ type: 'unlock', requestId: randomUUID(), capability: process.env.DEVKIT_UNLOCK_CAPABILITY, pid: process.pid, workerId: process.env.DEVKIT_UNLOCK_WORKER, credentialId: process.env.DEVKIT_UNLOCK_CREDENTIAL }) + String.fromCharCode(10)))",
  "  socket.on('data', chunk => {",
  "    payload += chunk",
  "    const newline = String.fromCharCode(10)",
  "    if (!payload.includes(newline)) return",
  "    const response = JSON.parse(payload.slice(0, payload.indexOf(newline)))",
  "    const expected = process.env.DEVKIT_UNLOCK_EXPECT === 'success'",
  "    process.exitCode = expected ? (response.ok && response.password === 'fixture-only-password' ? 0 : 1) : (!response.ok ? 0 : 1)",
  "    socket.end()",
  "  })",
  "  socket.once('error', () => { process.exitCode = 2 })",
  "})",
].join(String.fromCharCode(10))

function waitForExit(child: ChildProcess): Promise<number | null> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode)
  return new Promise(resolve => child.once('exit', code => resolve(code)))
}

describe('MCPWorkers Tool Router unlock broker', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('rejects a capability TTL longer than the fixed security maximum', async () => {
    await expect(createMcpWorkersToolRouterUnlockBroker({
      helperPath,
      promptForPassword: async () => 'unused',
      capabilityTtlMs: 30_001,
    })).rejects.toThrow('MCPWorkers Tool Router unlock capability TTL is invalid.')
  })

  it('delivers only the one-time vault unlock password to the verified Router process', async () => {
    const promptForPassword = vi.fn(async () => 'fixture-only-password')
    const broker = await createMcpWorkersToolRouterUnlockBroker({
      helperPath,
      promptForPassword,
    })
    const child = spawn(process.execPath, ['-e', clientScript], {
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe'],
      env: {
        ...process.env,
        DEVKIT_UNLOCK_PIPE: broker.path,
        DEVKIT_UNLOCK_CAPABILITY: broker.capability,
        DEVKIT_UNLOCK_WORKER: 'mcpworkers-manager',
        DEVKIT_UNLOCK_CREDENTIAL: 'tool-router-manager-read',
        DEVKIT_UNLOCK_EXPECT: 'success',
      },
    })
    try {
      if (!child.pid || !child.stdin) throw new Error('Test Router client did not start.')
      await broker.bindRouterPid(child.pid)
      child.stdin.end('START')
      await expect(waitForExit(child)).resolves.toBe(0)
      expect(promptForPassword).toHaveBeenCalledOnce()
    } finally {
      child.kill()
      await broker.close()
    }
  })

  it('expires an unused capability before accepting a Router request', async () => {
    const promptForPassword = vi.fn(async () => 'must-not-be-requested')
    const broker = await createMcpWorkersToolRouterUnlockBroker({
      helperPath,
      promptForPassword,
      capabilityTtlMs: 1_000,
    })
    const child = spawn(process.execPath, ['-e', clientScript], {
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe'],
      env: {
        ...process.env,
        DEVKIT_UNLOCK_PIPE: broker.path,
        DEVKIT_UNLOCK_CAPABILITY: broker.capability,
        DEVKIT_UNLOCK_WORKER: 'mcpworkers-manager',
        DEVKIT_UNLOCK_CREDENTIAL: 'tool-router-manager-read',
        DEVKIT_UNLOCK_EXPECT: 'failure',
      },
    })
    try {
      if (!child.pid || !child.stdin) throw new Error('Test Router client did not start.')
      await broker.bindRouterPid(child.pid)
      await new Promise(resolve => setTimeout(resolve, 1_100))
      child.stdin.end('START')
      await expect(waitForExit(child)).resolves.toBe(0)
      expect(promptForPassword).not.toHaveBeenCalled()
    } finally {
      child.kill()
      await broker.close()
    }
  })

  it('rejects a pipe client whose PID differs from the process bound by DevKit', async () => {
    const promptForPassword = vi.fn(async () => 'must-not-be-requested')
    const broker = await createMcpWorkersToolRouterUnlockBroker({
      helperPath,
      promptForPassword,
    })
    const child = spawn(process.execPath, ['-e', clientScript], {
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe'],
      env: {
        ...process.env,
        DEVKIT_UNLOCK_PIPE: broker.path,
        DEVKIT_UNLOCK_CAPABILITY: broker.capability,
        DEVKIT_UNLOCK_WORKER: 'mcpworkers-manager',
        DEVKIT_UNLOCK_CREDENTIAL: 'tool-router-manager-read',
        DEVKIT_UNLOCK_EXPECT: 'failure',
      },
    })
    try {
      if (!child.pid || !child.stdin) throw new Error('Test Router client did not start.')
      await broker.bindRouterPid(process.pid)
      child.stdin.end('START')
      await expect(waitForExit(child)).resolves.toBe(0)
      expect(promptForPassword).not.toHaveBeenCalled()
    } finally {
      child.kill()
      await broker.close()
    }
  })
})
