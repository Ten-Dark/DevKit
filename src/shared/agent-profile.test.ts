import { describe, expect, it } from 'vitest'
import {
  AGENT_PROFILE_APPROVAL_POLICY,
  AGENT_PROFILE_EXECUTION_POLICY,
  AGENT_PROFILE_SCHEMA_VERSION,
  isAgentProfile,
  isAgentProfileStoreDocument,
  normalizeAgentProfileInput,
} from './agent-profile.js'

const instanceId = '11111111-1111-4111-8111-111111111111'
const callerSecretRefId = '22222222-2222-4222-8222-222222222222'

function codeProfileInput(name = 'Code profile') {
  return {
    name,
    allowedModes: ['plan', 'code'],
    toolRouterCallerSecretRefId: callerSecretRefId,
    workerPermissions: [{
      workerId: 'deepseek',
      definitionId: 'deepseek-desktop',
      version: '1.0.0',
      instanceId,
      required: true,
      requiredCapabilities: ['read-files'],
      tools: [
        { name: 'read_file', access: 'read-only', approval: 'preapproved' },
        { name: 'write_file', access: 'mutating', approval: 'required' },
      ],
    }],
  }
}

describe('Agent Profile schema v1', () => {
  it('defaults to Plan-only with no Worker permissions or secret references', () => {
    const profile = normalizeAgentProfileInput({ name: '  Read-only  ' })

    expect(profile).toMatchObject({
      name: 'Read-only',
      allowedModes: ['plan'],
      clientTargets: ['multi-ai-aggregator'],
      workerPermissions: [],
      skills: [],
      toolRouterCallerSecretRefId: null,
      executionPolicy: AGENT_PROFILE_EXECUTION_POLICY,
      approvalPolicy: AGENT_PROFILE_APPROVAL_POLICY,
    })
  })

  it('accepts Code Mode only with explicit Worker tools and a profile-scoped caller secret reference', () => {
    const profile = normalizeAgentProfileInput(codeProfileInput())
    expect(profile.allowedModes).toEqual(['plan', 'code'])
    expect(profile.workerPermissions[0].tools).toHaveLength(2)
    expect(profile.toolRouterCallerSecretRefId).toBe(callerSecretRefId)
  })

  it('rejects Code Mode without a Worker permission and caller secret reference', () => {
    expect(() => normalizeAgentProfileInput({ name: 'Unsafe', allowedModes: ['plan', 'code'] }))
      .toThrow(/Worker tool permissions and a profile-scoped Tool Router caller secret/i)
  })

  it('rejects Worker permissions on a Plan-only profile', () => {
    const input = codeProfileInput()
    input.allowedModes = ['plan']
    expect(() => normalizeAgentProfileInput(input)).toThrow(/Plan-only profiles cannot carry Worker tool permissions/i)
  })

  it('never allows mutating tools to be preapproved', () => {
    const input = codeProfileInput()
    input.workerPermissions[0].tools[1].approval = 'preapproved'
    expect(() => normalizeAgentProfileInput(input)).toThrow(/Mutating tools must always require explicit approval/i)
  })

  it('rejects unknown fields so raw credentials cannot be added to the profile document', () => {
    expect(() => normalizeAgentProfileInput({ name: 'Leak', callerToken: 'mcpwtr_secret' }))
      .toThrow(/unsupported fields/i)
  })

  it('rejects duplicate Worker tool names and duplicate Worker assignments', () => {
    const duplicateTool = codeProfileInput()
    duplicateTool.workerPermissions[0].tools.push({ ...duplicateTool.workerPermissions[0].tools[0] })
    expect(() => normalizeAgentProfileInput(duplicateTool)).toThrow(/duplicate tool name/i)

    const duplicateWorker = codeProfileInput()
    duplicateWorker.workerPermissions.push({ ...duplicateWorker.workerPermissions[0] })
    expect(() => normalizeAgentProfileInput(duplicateWorker)).toThrow(/duplicate Worker permission/i)
  })

  it('rejects unsupported client targets and malformed secret reference IDs', () => {
    expect(() => normalizeAgentProfileInput({ name: 'Other client', clientTargets: ['cursor'] }))
      .toThrow(/Only the Multi-AI Aggregator/i)
    expect(() => normalizeAgentProfileInput({ name: 'Bad secret', toolRouterCallerSecretRefId: 'raw-secret' }))
      .toThrow(/secret reference must be a UUID/i)
  })

  it('validates stored profiles and project documents against the fixed policy invariants', () => {
    const normalized = normalizeAgentProfileInput({ name: 'Plan' })
    const now = new Date().toISOString()
    const profile = {
      schemaVersion: AGENT_PROFILE_SCHEMA_VERSION,
      id: '33333333-3333-4333-8333-333333333333',
      projectId: '44444444-4444-4444-8444-444444444444',
      ...normalized,
      createdAt: now,
      updatedAt: now,
    }
    const document = {
      schemaVersion: AGENT_PROFILE_SCHEMA_VERSION,
      projects: [{
        id: profile.projectId,
        rootPath: 'C:\\Projects\\Example',
        profiles: [profile],
      }],
    }

    expect(isAgentProfile(profile)).toBe(true)
    expect(isAgentProfileStoreDocument(document)).toBe(true)
    expect(isAgentProfile({ ...profile, executionPolicy: { ...profile.executionPolicy, maxConcurrentExecutors: 4 } })).toBe(false)
    expect(isAgentProfileStoreDocument({ ...document, extra: true })).toBe(false)
  })
})
