import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolRouterCallerSecretStore, type ToolRouterSecretEncryption } from './tool-router-caller-secret-store.js'

class TestEncryption implements ToolRouterSecretEncryption {
  constructor(private readonly available = true) {}
  isAvailable(): boolean { return this.available }
  encrypt(plaintext: string): string { return Buffer.from('encrypted:' + plaintext, 'utf8').toString('base64') }
  decrypt(encoded: string): string {
    const value = Buffer.from(encoded, 'base64').toString('utf8')
    if (!value.startsWith('encrypted:')) throw new Error('Invalid test ciphertext.')
    return value.slice('encrypted:'.length)
  }
}

const roots: string[] = []
const token = 'mcpwtr_' + 'A'.repeat(43)

async function createStore(encryption: ToolRouterSecretEncryption = new TestEncryption()) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-tool-router-secrets-'))
  roots.push(root)
  return {
    root,
    store: new ToolRouterCallerSecretStore(path.join(root, 'config', 'tool-router-callers.json'), encryption),
  }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true })))
})

describe('ToolRouterCallerSecretStore', () => {
  it('encrypts tokens at rest and resolves them only through the Main Process store', async () => {
    const { root, store } = await createStore()
    const secretRefId = randomUUID()
    const summary = await store.save({
      secretRefId,
      callerId: 'devkit-profile-test',
      token,
      allowedTools: ['worker__read', 'worker__list'],
    })

    expect(summary).toMatchObject({
      secretRefId,
      callerId: 'devkit-profile-test',
      allowedTools: ['worker__list', 'worker__read'],
    })
    expect(await store.resolve(secretRefId)).toBe(token)
    const persisted = await fs.readFile(path.join(root, 'config', 'tool-router-callers.json'), 'utf8')
    expect(persisted).not.toContain(token)
    expect(persisted).toContain(Buffer.from('encrypted:' + token, 'utf8').toString('base64'))
    expect(await store.list()).toHaveLength(1)
  })

  it('rejects invalid tokens, duplicate caller bindings and unavailable OS encryption', async () => {
    const { store } = await createStore()
    const secretRefId = randomUUID()
    await expect(store.save({
      secretRefId,
      callerId: 'caller-one',
      token: 'not-a-token',
      allowedTools: ['worker__read'],
    })).rejects.toThrow(/invalid/i)

    await store.save({ secretRefId, callerId: 'caller-one', token, allowedTools: ['worker__read'] })
    await expect(store.save({
      secretRefId: randomUUID(),
      callerId: 'caller-one',
      token,
      allowedTools: ['worker__read'],
    })).rejects.toThrow(/already bound/i)

    const unavailable = await createStore(new TestEncryption(false))
    await expect(unavailable.store.save({
      secretRefId: randomUUID(),
      callerId: 'caller-two',
      token,
      allowedTools: ['worker__read'],
    })).rejects.toThrow(/OS-backed encryption is unavailable/i)
  })

  it('fails closed on corrupt stores and removes a caller secret by opaque reference', async () => {
    const { root, store } = await createStore()
    const secretRefId = randomUUID()
    await store.save({ secretRefId, callerId: 'caller-one', token, allowedTools: ['worker__read'] })
    expect(await store.delete(secretRefId)).toBe(true)
    expect(await store.get(secretRefId)).toBeNull()
    expect(await store.delete(secretRefId)).toBe(false)

    const corrupt = path.join(root, 'config', 'corrupt.json')
    await fs.writeFile(corrupt, '{')
    const corruptStore = new ToolRouterCallerSecretStore(corrupt, new TestEncryption())
    await expect(corruptStore.list()).rejects.toThrow(/corrupt/i)
  })
})
