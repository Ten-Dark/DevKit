import { describe, expect, it } from 'vitest'
import net from 'node:net'
import { createMcpWorkersToolRouterShutdownPipeServer } from './mcpworkers-tool-router-runtime.js'

describe('MCPWorkers Tool Router shutdown pipe', () => {
  it.skipIf(process.platform !== 'win32')('accepts one READY handshake and sends one bounded shutdown command', async () => {
    const pipe = await createMcpWorkersToolRouterShutdownPipeServer()
    const client = net.createConnection(pipe.path)
    try {
      await new Promise<void>((resolve, reject) => {
        client.once('connect', resolve)
        client.once('error', reject)
      })
      client.write('READY\n')
      await pipe.waitForConnection(2_000)

      const commandPromise = new Promise<string>((resolve, reject) => {
        client.once('data', chunk => resolve(String(chunk)))
        client.once('error', reject)
      })
      await pipe.requestShutdown()
      const command = await commandPromise

      expect(command).toBe('shutdown\n')
    } finally {
      await pipe.close()
      client.destroy()
    }
  })

  it.skipIf(process.platform !== 'win32')('rejects a pending handshake immediately when the owner closes the pipe', async () => {
    const pipe = await createMcpWorkersToolRouterShutdownPipeServer()
    const pending = pipe.waitForConnection(2_000)

    await pipe.close()

    await expect(pending).rejects.toThrow('before its handshake')
  })
})
