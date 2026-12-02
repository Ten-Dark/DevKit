import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentProfileStore } from './agent-profile-store.js'
import type { ToolRouterCallerProvisioner } from './integrations/tool-router-caller-provisioner.js'
import type { AgentProfileInput } from '../shared/agent-profile.js'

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

  it('registers only project-scoped CRUD channels without a caller provisioner', () => {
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

  it('provisions callers only through Main Process services and revokes before permission changes', async () => {
    handlers.clear()
    const secretRefId = randomUUID()
    const callerProvisioner = {
      provision: vi.fn().mockResolvedValue({
        secretRefId,
        callerId: 'devkit-profile-test',
        allowedTools: ['deepseek__read-file'],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
      revoke: vi.fn().mockResolvedValue(true),
      getSummary: vi.fn().mockResolvedValue(null),
    } as unknown as ToolRouterCallerProvisioner
    registerAgentProfileHandlers(store, callerProvisioner)

    const create = handlers.get('agentProfiles:create')!
    const provision = handlers.get('agentProfiles:provisionToolRouterCaller')!
    const summary = handlers.get('agentProfiles:getToolRouterCallerSummary')!
    const update = handlers.get('agentProfiles:update')!
    const input: AgentProfileInput = {
      name: 'Code profile',
      allowedModes: ['plan', 'code'],
      workerPermissions: [{
        workerId: 'deepseek',
        definitionId: 'deepseek',
        version: '1.0.0',
        instanceId: randomUUID(),
        required: true,
        requiredCapabilities: ['mcp.tools'],
        tools: [{ name: 'read-file', access: 'read-only', approval: 'preapproved' }],
      }],
      toolRouterCallerSecretRefId: secretRefId,
    }
    const created = await create({}, projectRoot, input) as { id: string }
    const provisioned = await provision({}, projectRoot, created.id)
    expect(provisioned).not.toHaveProperty('token')
    await summary({}, projectRoot, created.id)
    expect(callerProvisioner.provision).toHaveBeenCalledOnce()
    expect(callerProvisioner.getSummary).toHaveBeenCalledWith(secretRefId)

    await update({}, projectRoot, created.id, {
      ...input,
      workerPermissions: [{
        ...input.workerPermissions![0]!,
        tools: [{ name: 'write-file', access: 'read-only', approval: 'required' }],
      }],
    })
    expect(callerProvisioner.revoke).toHaveBeenCalledWith(secretRefId)
  })

  it('does not delete a Code Mode profile if caller revocation fails', async () => {
    handlers.clear()
    const callerProvisioner = {
      provision: vi.fn(),
      revoke: vi.fn().mockRejectedValue(new Error('revocation unavailable')),
      getSummary: vi.fn(),
    } as unknown as ToolRouterCallerProvisioner
    registerAgentProfileHandlers(store, callerProvisioner)
    const input: AgentProfileInput = {
      name: 'Code profile',
      allowedModes: ['plan', 'code'],
      workerPermissions: [{
        workerId: 'deepseek',
        definitionId: 'deepseek',
        version: '1.0.0',
        instanceId: randomUUID(),
        required: true,
        requiredCapabilities: ['mcp.tools'],
        tools: [{ name: 'read-file', access: 'read-only', approval: 'preapproved' }],
      }],
      toolRouterCallerSecretRefId: randomUUID(),
    }
    const created = await store.createProfile(projectRoot, input)
    const remove = handlers.get('agentProfiles:delete')!
    await expect(remove({}, projectRoot, created.id)).rejects.toThrow(/revocation unavailable/)
    expect(await store.getProjectProfile(projectRoot, created.id)).not.toBeNull()
  })
})
