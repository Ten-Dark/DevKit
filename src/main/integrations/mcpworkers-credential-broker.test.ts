import { existsSync } from 'node:fs'
import net from 'node:net'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRuntimeCredentialBroker, type RuntimeCredentialBrokerServer } from './mcpworkers-credential-broker.js'

const helperPath = path.resolve(process.cwd(), 'resources/native/DevKit.CredentialBroker.exe')
const brokers: RuntimeCredentialBrokerServer[] = []

afterEach(async () => {
  await Promise.all(brokers.splice(0).map((broker) => broker.close()))
})

async function requestBroker(
  broker: RuntimeCredentialBrokerServer,
  overrides: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const requestId = randomUUID()
    const socket = net.createConnection(broker.path)
    let response = ''
    socket.setEncoding('utf8')
    socket.once('error', reject)
    socket.on('data', (chunk: string) => {
      response += chunk
      const newline = response.indexOf('\n')
      if (newline < 0) return
      socket.destroy()
      resolve(JSON.parse(response.slice(0, newline)) as Record<string, unknown>)
    })
    socket.once('connect', () => socket.write(JSON.stringify({
      type: 'resolve',
      requestId,
      capability: broker.capability,
      pid: process.pid,
      workerId: 'localmcp',
      credentialId: 'mcp-server-env-1234567890abcdef1234567890abcdef',
      reference: 'Dev Secrets/GitHub Token',
      ...overrides,
    }) + '\n'))
  })
}

async function createBroker(options: {
  resolveCredential?: (request: { workerId: string; credentialId: string; reference: string }) => Promise<string>
  verifyManagerProcess?: (pid: number) => Promise<boolean>
} = {}): Promise<RuntimeCredentialBrokerServer> {
  const broker = await createRuntimeCredentialBroker({
    helperPath,
    resolveCredential: options.resolveCredential ?? vi.fn().mockResolvedValue('test-secret'),
    verifyManagerProcess: options.verifyManagerProcess ?? vi.fn().mockResolvedValue(true),
  })
  brokers.push(broker)
  await broker.setManagerPid(process.pid)
  return broker
}

describe('MCPWorkers Runtime credential broker', () => {
  it.skipIf(process.platform !== 'win32' || !existsSync(helperPath))('verifies the actual named-pipe client PID and resolves one bounded credential', async () => {
    const resolveCredential = vi.fn().mockResolvedValue('test-secret')
    const verifyManagerProcess = vi.fn().mockResolvedValue(true)
    const broker = await createBroker({ resolveCredential, verifyManagerProcess })
    const response = await requestBroker(broker)
    expect(response.ok).toBe(true)
    expect(response.secret).toBe('test-secret')
    expect(verifyManagerProcess).toHaveBeenCalledWith(process.pid)
    expect(resolveCredential).toHaveBeenCalledWith({
      workerId: 'localmcp',
      credentialId: 'mcp-server-env-1234567890abcdef1234567890abcdef',
      reference: 'Dev Secrets/GitHub Token',
    })
  })

  it.skipIf(process.platform !== 'win32' || !existsSync(helperPath))('rejects a wrong capability before resolving a secret', async () => {
    const resolveCredential = vi.fn().mockResolvedValue('test-secret')
    const verifyManagerProcess = vi.fn().mockResolvedValue(true)
    const broker = await createBroker({ resolveCredential, verifyManagerProcess })
    const response = await requestBroker(broker, { capability: '0'.repeat(64) })
    expect(response.ok).toBe(false)
    expect(resolveCredential).not.toHaveBeenCalled()
    expect(verifyManagerProcess).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform !== 'win32' || !existsSync(helperPath))('rejects non-LocalMCP credential requests before resolving a secret', async () => {
    const resolveCredential = vi.fn().mockResolvedValue('test-secret')
    const verifyManagerProcess = vi.fn().mockResolvedValue(true)
    const broker = await createBroker({ resolveCredential, verifyManagerProcess })
    const response = await requestBroker(broker, { workerId: 'chat2agent' })
    expect(response.ok).toBe(false)
    expect(resolveCredential).not.toHaveBeenCalled()
    expect(verifyManagerProcess).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform !== 'win32' || !existsSync(helperPath))('rejects a claimed PID that differs from the OS-authenticated pipe client PID', async () => {
    const resolveCredential = vi.fn().mockResolvedValue('test-secret')
    const broker = await createBroker({ resolveCredential })
    const response = await requestBroker(broker, { pid: process.pid + 100_000 })
    expect(response.ok).toBe(false)
    expect(resolveCredential).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform !== 'win32' || !existsSync(helperPath))('fails closed when DevKit can no longer verify the Manager process', async () => {
    const resolveCredential = vi.fn().mockResolvedValue('test-secret')
    const broker = await createBroker({
      resolveCredential,
      verifyManagerProcess: vi.fn().mockResolvedValue(false),
    })
    const response = await requestBroker(broker)
    expect(response.ok).toBe(false)
    expect(response.secret).toBeNull()
    expect(resolveCredential).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform !== 'win32' || !existsSync(helperPath))('preserves multiline secret values through JSON framing', async () => {
    const broker = await createBroker({
      resolveCredential: vi.fn().mockResolvedValue('line one\nline two'),
    })
    const response = await requestBroker(broker)
    expect(response).toMatchObject({ ok: true, secret: 'line one\nline two' })
  })
})
