import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentProfileStore } from './agent-profile-store.js'

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())

vi.mock('./ipc-registry.js', () => ({
  registerIpcHandler: (channel: string, handler: (...args: unknown[]) => unknown) => {
    handlers.set(channel, handler)
  },
}))

import { registerAgentProfileHandlers } from './agent-profile-ipc.js'

const profileInput = { name: 'Core Development' }

describe('Agent Profile IPC', () => {
  let tempRoot: string
  let projectRoot: string
  let otherProjectRoot: string
  let store: AgentProfileStore

  beforeEach(async () => {
    handlers.clear()
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-agent-profile-ipc-'))
    projectRoot = path.join(tempRoot, 'project')
    otherProjectRoot = path.join(tempRoot, 'other-project')
    await fs.mkdir(projectRoot)
    await fs.mkdir(otherProjectRoot)
    store = new AgentProfileStore(path.join(tempRoot, 'config', 'agent-profiles.json'))
    registerAgentProfileHandlers(store)
  })

  it('registers only project-scoped CRUD channels', () => {
    expect([...handlers.keys()]).toEqual([
      'agentProfiles:list',
      'agentProfiles:get',
      'agentProfiles:create',
      'agentProfiles:update',
      'agentProfiles:delete',
    ])
  })

  it('creates, lists, reads, updates and deletes a profile within its selected project', async () => {
    const create = handlers.get('agentProfiles:create')!
    const list = handlers.get('agentProfiles:list')!
    const get = handlers.get('agentProfiles:get')!
    const update = handlers.get('agentProfiles:update')!
    const remove = handlers.get('agentProfiles:delete')!

    const created = await create({}, projectRoot, profileInput) as { id: string; name: string }
    expect(created.name).toBe('Core Development')
    expect(await list({}, projectRoot)).toHaveLength(1)
    expect(await get({}, projectRoot, created.id)).toMatchObject({ id: created.id })
    expect(await get({}, otherProjectRoot, created.id)).toBeNull()
    await expect(update({}, otherProjectRoot, created.id, { name: 'Wrong project' }))
      .rejects.toThrow(/selected project/i)

    const updated = await update({}, projectRoot, created.id, { name: 'Updated profile' }) as { name: string }
    expect(updated.name).toBe('Updated profile')
    expect(await remove({}, otherProjectRoot, created.id)).toBe(false)
    expect(await remove({}, projectRoot, created.id)).toBe(true)
    expect(await list({}, projectRoot)).toHaveLength(0)
  })

  it('rejects invalid project roots and profile inputs at the privileged boundary', async () => {
    const create = handlers.get('agentProfiles:create')!
    await expect(create({}, 'relative/project', profileInput)).rejects.toThrow(/absolute directory path/i)
    await expect(create({}, projectRoot, { name: '', callerToken: 'raw-secret' }))
      .rejects.toThrow(/unsupported fields|name must/i)
  })
})
