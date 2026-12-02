import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AgentProfileStore } from './agent-profile-store.js'
import type { AgentProfileInput } from '../shared/agent-profile.js'

const workerInstanceId = '11111111-1111-4111-8111-111111111111'
const callerSecretRefId = '22222222-2222-4222-8222-222222222222'

function planInput(name: string) {
  return { name }
}
function codeInput(name: string): AgentProfileInput {

  return {
    name,
    allowedModes: ['plan', 'code'],
    toolRouterCallerSecretRefId: callerSecretRefId,
    workerPermissions: [{
      workerId: 'deepseek',
      definitionId: 'deepseek-desktop',
      version: '1.0.0',
      instanceId: workerInstanceId,
      required: true,
      requiredCapabilities: ['read-files'],
      tools: [{ name: 'read_file', access: 'read-only', approval: 'preapproved' }],
    }],
  }
}

describe('AgentProfileStore', () => {
  let tempRoot: string
  let projectA: string
  let projectB: string
  let storePath: string
  let store: AgentProfileStore

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-agent-profiles-'))
    projectA = path.join(tempRoot, 'project-a')
    projectB = path.join(tempRoot, 'project-b')
    await fs.mkdir(projectA)
    await fs.mkdir(projectB)
    storePath = path.join(tempRoot, 'workspace', 'config', 'agent-profiles.json')
    store = new AgentProfileStore(storePath)
  })

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true })
  })

  it('creates profiles with a stable project identity and persists only logical secret references', async () => {
    const first = await store.createProfile(projectA, planInput('Planning'))
    const second = await store.createProfile(projectA, codeInput('Implementation'))

    expect(first.projectId).toBe(second.projectId)
    expect(first.id).not.toBe(second.id)
    expect(second.toolRouterCallerSecretRefId).toBe(callerSecretRefId)

    const document = JSON.parse(await fs.readFile(storePath, 'utf8'))
    expect(document.projects).toHaveLength(1)
    expect(document.projects[0].rootPath).toBe(await fs.realpath(projectA))
    expect(document.projects[0].profiles).toHaveLength(2)
    expect(JSON.stringify(document)).not.toContain('mcpwtr_')
  })

  it('isolates projects and filters profiles by canonical project root', async () => {
    const profileA = await store.createProfile(projectA, planInput('Default'))
    const profileB = await store.createProfile(projectB, planInput('Default'))

    expect(profileA.projectId).not.toBe(profileB.projectId)
    expect(await store.listProfiles(projectA)).toHaveLength(1)
    expect(await store.listProfiles(projectB)).toHaveLength(1)
    expect(await store.listProfiles()).toHaveLength(2)
  })

  it('updates a profile without changing its identity or creation timestamp', async () => {
    const created = await store.createProfile(projectA, planInput('Original'))
    await new Promise((resolve) => setTimeout(resolve, 5))
    const updated = await store.updateProfile(created.id, { name: 'Updated', description: 'Updated description' })

    expect(updated.id).toBe(created.id)
    expect(updated.projectId).toBe(created.projectId)
    expect(updated.createdAt).toBe(created.createdAt)
    expect(updated.updatedAt).not.toBe(created.updatedAt)
    expect(updated.name).toBe('Updated')
  })

  it('rejects duplicate names within a project but allows the same name in another project', async () => {
    await store.createProfile(projectA, planInput('Default'))
    await expect(store.createProfile(projectA, planInput('default'))).rejects.toThrow(/already exists/i)
    await expect(store.createProfile(projectB, planInput('Default'))).resolves.toBeDefined()
  })

  it('serializes concurrent profile writes without losing updates', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, index) => store.createProfile(projectA, planInput(`Profile ${index}`))))
    const profiles = await store.listProfiles(projectA)
    expect(profiles).toHaveLength(12)
    expect(new Set(profiles.map((profile) => profile.id)).size).toBe(12)
  })

  it('deletes profiles and preserves the project identity record', async () => {
    const profile = await store.createProfile(projectA, planInput('Delete me'))
    expect(await store.deleteProfile(profile.id)).toBe(true)
    expect(await store.deleteProfile(profile.id)).toBe(false)
    const projects = await store.listProjects()
    expect(projects).toHaveLength(1)
    expect(projects[0].id).toBe(profile.projectId)
    expect(projects[0].profiles).toHaveLength(0)
  })

  it('fails closed on corrupt storage without overwriting the original file', async () => {
    await fs.mkdir(path.dirname(storePath), { recursive: true })
    const corrupt = '{not-json'
    await fs.writeFile(storePath, corrupt, 'utf8')

    await expect(store.listProfiles()).rejects.toThrow(/corrupt/i)
    expect(await fs.readFile(storePath, 'utf8')).toBe(corrupt)
  })

  it('rejects non-directory and missing project roots', async () => {
    await expect(store.createProfile(path.join(projectA, 'missing'), planInput('Missing'))).rejects.toThrow()
    const filePath = path.join(tempRoot, 'not-a-directory.txt')
    await fs.writeFile(filePath, 'file')
    await expect(store.createProfile(filePath, planInput('File'))).rejects.toThrow(/real directory/i)
  })

  it('rejects raw tokens and Code Mode without a profile-scoped credential reference', async () => {
    await expect(store.createProfile(projectA, { name: 'Secret', callerToken: 'mcpwtr_raw' } as never))
      .rejects.toThrow(/unsupported fields/i)
    const invalidCode = codeInput('Missing reference')
    invalidCode.toolRouterCallerSecretRefId = null
    await expect(store.createProfile(projectA, invalidCode)).rejects.toThrow(/Code Mode requires/i)
  })

  it('scopes profile reads, updates and deletes to the selected canonical project root', async () => {
    const profileA = await store.createProfile(projectA, planInput('Project A'))
    const profileB = await store.createProfile(projectB, planInput('Project B'))

    expect(await store.getProjectProfile(projectB, profileA.id)).toBeNull()
    await expect(store.updateProjectProfile(projectB, profileA.id, planInput('Hijack')))
      .rejects.toThrow(/not found in the selected project/i)
    expect(await store.deleteProjectProfile(projectB, profileA.id)).toBe(false)
    expect((await store.getProjectProfile(projectA, profileA.id))?.name).toBe('Project A')
    expect((await store.getProjectProfile(projectB, profileB.id))?.name).toBe('Project B')
    const updated = await store.updateProjectProfile(projectA, profileA.id, planInput('Project A updated'))
    expect(updated.name).toBe('Project A updated')
    expect(await store.deleteProjectProfile(projectA, profileA.id)).toBe(true)
  })

  it('rejects relative store paths', () => {
    expect(() => new AgentProfileStore('relative/agent-profiles.json')).toThrow(/must be absolute/i)
  })
})
