import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { AggregatorControlPipe } from './aggregator-control-pipe.js'

function createPipeHarness(autoRespond = true) {
  const stream = new PassThrough()
  const pipe = new AggregatorControlPipe(stream)
  pipe.start()
  const outbound: string[] = []
  stream.on('data', chunk => {
    const line = chunk.toString().trim()
    if (!line) return
    outbound.push(line)
    let message: unknown
    try { message = JSON.parse(line) } catch { return }
    if (autoRespond && typeof message === 'object' && message !== null
      && (message as Record<string, unknown>).type === 'tool-router.get-status') {
      const requestId = (message as Record<string, unknown>).requestId
      stream.write(JSON.stringify({
        type: 'response', requestId, ok: true, result: { profileIds: ['profile-a'] },
      }) + String.fromCharCode(10))
    }
  })
  stream.write(JSON.stringify({ type: 'ready', protocolVersion: 1 }) + String.fromCharCode(10))
  return { stream, pipe, outbound }
}

describe('AggregatorControlPipe', () => {
  it('correlates control responses without exposing caller tokens', async () => {
    const { pipe, outbound } = createPipeHarness()
    await pipe.waitUntilReady()
    const result = await pipe.request<{ profileIds: string[] }>('tool-router.get-status')
    expect(result).toEqual({ profileIds: ['profile-a'] })
    expect(outbound.some(line => line.includes('callerToken'))).toBe(false)
    pipe.close()
  })

  it('rejects requests when the child control channel closes', async () => {
    const { stream, pipe } = createPipeHarness(false)
    await pipe.waitUntilReady()
    const request = pipe.request('tool-router.get-status')
    stream.destroy()
    await expect(request).rejects.toThrow(/closed/)
  })

  it('closes on control messages that exceed the bounded message size', async () => {
    const stream = new PassThrough()
    const pipe = new AggregatorControlPipe(stream)
    pipe.start()
    stream.write('x'.repeat(70 * 1024))
    await new Promise(resolve => setImmediate(resolve))
    expect(pipe.isReady).toBe(false)
    pipe.close()
  })
})
