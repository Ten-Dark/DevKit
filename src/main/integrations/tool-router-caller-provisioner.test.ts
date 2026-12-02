import fs from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentProfile } from '../../shared/agent-profile.js'
import { ToolRouterCallerCli, ToolRouterCallerProvisioner, type ToolRouterCallerAdmin } from './tool-router-caller-provisioner.js'
import { ToolRouterCallerSecretStore, type ToolRouterSecretEncryption } from '../security/tool-router-caller-secret-store.js'

class TestEncryption implements ToolRouterSecretEncryption {
  isAvailable(): boolean { return true }
  encrypt(plaintext: string): string { return Buffer.from(plaintext, 'utf8').toString('base64') }
  decrypt(encoded: string): string { return Buffer.from(encoded, 'base64').toString('utf8') }
}

const roots: string[] = []
const token = 'mcpwtr_' + 'B'.repeat(43)

async function createStore() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-tool-router-provisioner-'))
  roots.push(root)
  return new ToolRouterCallerSecretStore(path.join(root, 'caller-secrets.json'), new TestEncryption())
}

function profile(overrides: Partial<AgentProfile> = {}): AgentProfile {
  return {
    schemaVersion: 1,
    id: randomUUID(),
    projectId: randomUUID(),
    name: 'Code profile',
    description: '',
    allowedModes: ['plan', 'code'],
    clientTargets: ['multi-ai-aggregator'],
    workerPermissions: [{
      workerId: 'deepseek',
      definitionId: 'deepseek',
      version: '1.0.0',
      instanceId: randomUUID(),
      required: true,
      requiredCapabilities: ['mcp.tools'],
      tools: [
        { name: 'read-file', access: 'read-only', approval: 'preapproved' },
        { name: 'write-file', access: 'mutating', approval: 'required' },
      ],
    }],
    skills: [],
    toolRouterCallerSecretRefId: randomUUID(),
    executionPolicy: { maxConcurrentExecutors: 1, allowParallelReadOnlyAnalysis: true, allowParallelToolExecution: false },
    approvalPolicy: {
      requireFinalSynthesisBeforeCode: true,
      requireApprovalForMutatingTools: true,
      requireApprovalForUnknownTools: true,
      defaultToolApproval: 'required',
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true })))
})

describe('ToolRouterCallerProvisioner', () => {
  it('creates a profile-scoped least-privilege caller and keeps the token out of metadata', async () => {
    const secrets = await createStore()
    const admin: ToolRouterCallerAdmin = {
      create: vi.fn().mockImplementation(async input => ({
        ...input,
        createdAt: new Date().toISOString(),
        token,
      })),
      revoke: vi.fn().mockResolvedValue(undefined),
    }
    const provisioner = new ToolRouterCallerProvisioner(admin, secrets)
    const input = profile()
    const result = await provisioner.provision(input)

    expect(admin.create).toHaveBeenCalledWith({
      callerId: result.callerId,
      allowedTools: ['deepseek__read-file'],
    })
    expect(result.callerId).toMatch(new RegExp('^devkit-profile-' + input.id + '-'))
    expect(result).not.toHaveProperty('token')
    expect(await provisioner.resolveForAggregator(input.toolRouterCallerSecretRefId!)).toBe(token)
    expect(await provisioner.getSummary(input.toolRouterCallerSecretRefId!)).toMatchObject({
      secretRefId: input.toolRouterCallerSecretRefId,
      allowedTools: ['deepseek__read-file'],
    })
  })

  it('does not silently reuse a caller when the Agent Profile permissions have changed', async () => {
    const secrets = await createStore()
    const admin: ToolRouterCallerAdmin = {
      create: vi.fn().mockImplementation(async input => ({ ...input, createdAt: new Date().toISOString(), token })),
      revoke: vi.fn().mockResolvedValue(undefined),
    }
    const provisioner = new ToolRouterCallerProvisioner(admin, secrets)
    const input = profile()
    await provisioner.provision(input)
    const changed = {
      ...input,
      workerPermissions: input.workerPermissions.map(worker => ({
        ...worker,
        tools: [{ name: 'write-file', access: 'read-only' as const, approval: 'required' as const }],
      })),
    }

    await expect(provisioner.provision(changed)).rejects.toThrow(/different policy/i)
    expect(admin.create).toHaveBeenCalledTimes(1)
  })

  it('revokes the runtime caller before deleting its encrypted secret', async () => {
    const secrets = await createStore()
    const admin: ToolRouterCallerAdmin = {
      create: vi.fn().mockImplementation(async input => ({ ...input, createdAt: new Date().toISOString(), token })),
      revoke: vi.fn().mockResolvedValue(undefined),
    }
    const provisioner = new ToolRouterCallerProvisioner(admin, secrets)
    const input = profile()
    await provisioner.provision(input)

    const summary = await provisioner.getSummary(input.toolRouterCallerSecretRefId!)
    expect(await provisioner.revoke(input.toolRouterCallerSecretRefId!)).toBe(true)
    expect(admin.revoke).toHaveBeenCalledWith(summary?.callerId)
    await expect(provisioner.resolveForAggregator(input.toolRouterCallerSecretRefId!)).rejects.toThrow(/not found/i)
  })

  it('invokes the caller CLI without a shell or token arguments and captures the one-time token in Main Process memory', async () => {
    const root = await fs.mkdtemp(path.join(process.cwd(), '.tmp-tool-router-cli-'))
    roots.push(root)
    const entryPath = path.join(root, 'caller-cli.cjs')
    const script = [
      "const [command, action, ...args] = process.argv.slice(2)",
      "const token = 'mcpwtr_' + 'B'.repeat(43)",
      "if (command !== 'caller') process.exit(2)",
      "if (action === 'create') {",
      "  const callerId = args[1]",
      "  const allowedTools = args[3].split(',')",
      "  process.stdout.write(JSON.stringify({ callerId, allowedTools, createdAt: new Date().toISOString(), token }))",
      "} else if (action === 'revoke') {",
      "  process.stdout.write(JSON.stringify({ caller: { callerId: args[0], revokedAt: new Date().toISOString() } }))",
      "} else { process.exit(2) }",
    ].join(String.fromCharCode(10))
    await fs.writeFile(entryPath, script, 'utf8')

    const direct = spawnSync(process.execPath, [entryPath, 'caller', 'create', '--id', 'direct-test', '--tools', 'worker__read'], {
      cwd: root,
      env: { ...process.env, MCPWORKERS_DATA_ROOT: root },
      encoding: 'utf8',
    })
    expect(direct.status, direct.stderr).toBe(0)

    const cli = new ToolRouterCallerCli({ entryPath, getDataRoot: () => root })
    const created = await cli.create({
      callerId: 'devkit-profile-cli-test',
      allowedTools: ['worker__read', 'worker__list'],
    })
    expect(created.token).toBe(token)
    expect(created.allowedTools).toEqual(['worker__list', 'worker__read'])
    await cli.revoke(created.callerId)
  })

  it('revokes a runtime caller if its token cannot be encrypted and stored', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devkit-tool-router-provision-failure-'))
    roots.push(root)
    const secrets = new ToolRouterCallerSecretStore(
      path.join(root, 'caller-secrets.json'),
      new (class implements ToolRouterSecretEncryption {
        isAvailable(): boolean { return false }
        encrypt(value: string): string { return value }
        decrypt(value: string): string { return value }
      })(),
    )
    const admin: ToolRouterCallerAdmin = {
      create: vi.fn().mockImplementation(async input => ({
        ...input,
        createdAt: new Date().toISOString(),
        token,
      })),
      revoke: vi.fn().mockResolvedValue(undefined),
    }
    const provisioner = new ToolRouterCallerProvisioner(admin, secrets)
    await expect(provisioner.provision(profile())).rejects.toThrow(/OS-backed encryption is unavailable/i)
    expect(admin.revoke).toHaveBeenCalledOnce()
  })
})
