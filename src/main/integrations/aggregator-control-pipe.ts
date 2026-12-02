import { randomUUID } from 'node:crypto'
import type { Duplex } from 'node:stream'

const CONTROL_PROTOCOL_VERSION = 1
const MAX_CONTROL_MESSAGE_BYTES = 64 * 1024
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000

interface PendingRequest {
  resolve(value: unknown): void
  reject(error: Error): void
  timeout: NodeJS.Timeout
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export class AggregatorControlPipe {
  private buffer = ''
  private readonly pending = new Map<string, PendingRequest>()
  private started = false
  private closed = false
  private ready = false
  private resolveReady!: () => void
  private readonly readyPromise = new Promise<void>(resolve => {
    this.resolveReady = resolve
  })

  constructor(private readonly stream: Duplex) {}

  get isReady(): boolean {
    return this.ready && !this.closed
  }

  start(): void {
    if (this.started) throw new Error('Aggregator control pipe has already started.')
    this.started = true
    this.stream.on('data', this.onData)
    this.stream.once('error', this.onClosed)
    this.stream.once('close', this.onClosed)
  }

  async waitUntilReady(timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS): Promise<void> {
    if (this.isReady) return
    if (this.closed) throw new Error('Aggregator DevKit control channel closed before readiness.')
    let timer: NodeJS.Timeout | undefined
    try {
      await Promise.race([
        this.readyPromise,
        new Promise<void>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Aggregator DevKit control channel readiness timed out.')), timeoutMs)
        }),
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
    if (!this.isReady) throw new Error('Aggregator DevKit control channel is not ready.')
  }

  async request<T>(type: 'tool-router.connect' | 'tool-router.disconnect' | 'tool-router.get-status', payload: Record<string, unknown> = {}): Promise<T> {
    if (!this.isReady) throw new Error('Launch Multi-AI Aggregator from DevKit to enable the secure control channel.')
    const requestId = randomUUID()
    const serialized = JSON.stringify({
      protocolVersion: CONTROL_PROTOCOL_VERSION,
      requestId,
      type,
      ...payload,
    }) + '\n'
    const buffer = Buffer.from(serialized, 'utf8')
    if (buffer.byteLength > MAX_CONTROL_MESSAGE_BYTES) {
      buffer.fill(0)
      throw new Error('Aggregator control request exceeds its size limit.')
    }

    return await new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(requestId)
        buffer.fill(0)
        reject(new Error('Aggregator control request timed out.'))
      }, DEFAULT_REQUEST_TIMEOUT_MS)
      const pending: PendingRequest = {
        resolve: value => resolve(value as T),
        reject,
        timeout,
      }
      this.pending.set(requestId, pending)
      try {
        this.stream.write(buffer, error => {
          buffer.fill(0)
          if (error) {
            clearTimeout(timeout)
            this.pending.delete(requestId)
            reject(new Error('Could not send a request through the Aggregator control channel.'))
          }
        })
      } catch {
        clearTimeout(timeout)
        this.pending.delete(requestId)
        buffer.fill(0)
        reject(new Error('Could not send a request through the Aggregator control channel.'))
      }
    })
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.ready = false
    this.resolveReady()
    this.stream.removeListener('data', this.onData)
    this.stream.removeListener('error', this.onClosed)
    this.stream.removeListener('close', this.onClosed)
    for (const [requestId, pending] of this.pending) {
      clearTimeout(pending.timeout)
      pending.reject(new Error('Aggregator DevKit control channel closed.'))
      this.pending.delete(requestId)
    }
    this.stream.end()
  }

  private readonly onData = (chunk: Buffer | string): void => {
    this.buffer += chunk.toString()
    if (Buffer.byteLength(this.buffer, 'utf8') > MAX_CONTROL_MESSAGE_BYTES && !this.buffer.includes('\n')) {
      this.close()
      return
    }

    let newlineIndex = this.buffer.indexOf('\n')
    while (newlineIndex >= 0) {
      const line = this.buffer.slice(0, newlineIndex).trim()
      this.buffer = this.buffer.slice(newlineIndex + 1)
      if (Buffer.byteLength(line, 'utf8') > MAX_CONTROL_MESSAGE_BYTES) {
        this.close()
        return
      }
      if (line) this.handleLine(line)
      newlineIndex = this.buffer.indexOf('\n')
    }
  }

  private readonly onClosed = (): void => {
    this.close()
  }

  private handleLine(line: string): void {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      this.close()
      return
    }
    if (!isRecord(parsed)) {
      this.close()
      return
    }

    if (parsed.type === 'ready') {
      if (parsed.protocolVersion !== CONTROL_PROTOCOL_VERSION) {
        this.close()
        return
      }
      this.ready = true
      this.resolveReady()
      return
    }

    if (parsed.type !== 'response' || typeof parsed.requestId !== 'string'
      || typeof parsed.ok !== 'boolean') return
    const pending = this.pending.get(parsed.requestId)
    if (!pending) return
    this.pending.delete(parsed.requestId)
    clearTimeout(pending.timeout)
    if (parsed.ok) {
      pending.resolve(parsed.result)
      return
    }
    const error = isRecord(parsed.error) && typeof parsed.error.message === 'string'
      ? parsed.error.message.slice(0, 512)
      : 'Aggregator control request failed.'
    pending.reject(new Error(error))
  }
}
