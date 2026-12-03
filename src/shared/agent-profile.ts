export const AGENT_PROFILE_SCHEMA_VERSION = 1 as const

export const AGENT_PROFILE_EXECUTION_POLICY = {
  maxConcurrentExecutors: 1,
  allowParallelReadOnlyAnalysis: true,
  allowParallelToolExecution: false,
} as const

export const AGENT_PROFILE_APPROVAL_POLICY = {
  requireFinalSynthesisBeforeCode: true,
  requireApprovalForMutatingTools: true,
  requireApprovalForUnknownTools: true,
  defaultToolApproval: 'required',
} as const

export type AgentExecutionMode = 'plan' | 'code'
export type AgentToolAccess = 'read-only' | 'mutating'
export type AgentToolApproval = 'required' | 'preapproved'

export interface AgentToolPermission {
  name: string
  access: AgentToolAccess
  approval: AgentToolApproval
}

export interface AgentWorkerPermission {
  workerId: string
  definitionId: string
  version: string
  instanceId: string
  required: boolean
  requiredCapabilities: string[]
  tools: AgentToolPermission[]
}

export interface AgentSkillReference {
  skillId: string
  version: string
  required: boolean
}

export interface AgentProfileInput {
  name: string
  description?: string
  allowedModes?: AgentExecutionMode[]
  clientTargets?: Array<'multi-ai-aggregator'>
  workerPermissions?: AgentWorkerPermission[]
  skills?: AgentSkillReference[]
  toolRouterCallerSecretRefId?: string | null
}

export interface AgentProfile {
  schemaVersion: typeof AGENT_PROFILE_SCHEMA_VERSION
  id: string
  projectId: string
  name: string
  description: string
  allowedModes: AgentExecutionMode[]
  clientTargets: Array<'multi-ai-aggregator'>
  workerPermissions: AgentWorkerPermission[]
  skills: AgentSkillReference[]
  toolRouterCallerSecretRefId: string | null
  executionPolicy: typeof AGENT_PROFILE_EXECUTION_POLICY
  approvalPolicy: typeof AGENT_PROFILE_APPROVAL_POLICY
  createdAt: string
  updatedAt: string
}

export interface AgentProfileProject {
  id: string
  rootPath: string
  profiles: AgentProfile[]
}

export interface AgentProfileStoreDocument {
  schemaVersion: typeof AGENT_PROFILE_SCHEMA_VERSION
  projects: AgentProfileProject[]
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const WORKER_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/
const TOOL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const CAPABILITY_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/
const SKILL_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/
const SEMVER_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(record).every((key) => allowed.includes(key))
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 32 || code === 127) return true
  }
  return false
}

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
}

function normalizeToolPermissions(value: unknown): AgentWorkerPermission[] {
  if (!Array.isArray(value) || value.length > 64) throw new Error('Agent Profile worker permissions must be an array of at most 64 entries.')
  const seenWorkers = new Set<string>()
  return value.map((entry) => {
    if (!isRecord(entry) || !hasOnlyKeys(entry, ['workerId', 'definitionId', 'version', 'instanceId', 'required', 'requiredCapabilities', 'tools'])
      || typeof entry.workerId !== 'string' || !WORKER_ID_PATTERN.test(entry.workerId)
      || typeof entry.definitionId !== 'string' || !WORKER_ID_PATTERN.test(entry.definitionId)
      || typeof entry.version !== 'string' || entry.version.length > 64 || !SEMVER_PATTERN.test(entry.version)
      || typeof entry.instanceId !== 'string' || !UUID_PATTERN.test(entry.instanceId)
      || typeof entry.required !== 'boolean'
      || !Array.isArray(entry.requiredCapabilities) || entry.requiredCapabilities.length > 64
      || !entry.requiredCapabilities.every((capability) => typeof capability === 'string' && CAPABILITY_PATTERN.test(capability))
      || !Array.isArray(entry.tools) || entry.tools.length === 0 || entry.tools.length > 256) {
      throw new Error('Agent Profile contains an invalid Worker permission entry.')
    }
    const workerKey = `${entry.workerId}:${entry.instanceId}`
    if (seenWorkers.has(workerKey)) throw new Error('Agent Profile contains duplicate Worker permission entries.')
    seenWorkers.add(workerKey)
    if (new Set(entry.requiredCapabilities).size !== entry.requiredCapabilities.length) {
      throw new Error('Agent Profile contains duplicate required Worker capabilities.')
    }

    const seenTools = new Set<string>()
    const tools = entry.tools.map((tool) => {
      if (!isRecord(tool) || !hasOnlyKeys(tool, ['name', 'access', 'approval'])
        || typeof tool.name !== 'string' || !TOOL_NAME_PATTERN.test(tool.name)
        || (tool.access !== 'read-only' && tool.access !== 'mutating')
        || (tool.approval !== 'required' && tool.approval !== 'preapproved')) {
        throw new Error('Agent Profile contains an invalid tool permission.')
      }
      if (seenTools.has(tool.name)) throw new Error('Agent Profile contains a duplicate tool name for one Worker.')
      if (tool.access === 'mutating' && tool.approval !== 'required') {
        throw new Error('Mutating tools must always require explicit approval.')
      }
      seenTools.add(tool.name)
      return { name: tool.name, access: tool.access as AgentToolAccess, approval: tool.approval as AgentToolApproval }
    })
    return {
      workerId: entry.workerId,
      definitionId: entry.definitionId,
      version: entry.version,
      instanceId: entry.instanceId,
      required: entry.required,
      requiredCapabilities: [...entry.requiredCapabilities] as string[],
      tools,
    }
  })
}

function normalizeSkills(value: unknown): AgentSkillReference[] {
  if (!Array.isArray(value) || value.length > 64) throw new Error('Agent Profile Skills must be an array of at most 64 entries.')
  const seen = new Set<string>()
  return value.map((entry) => {
    if (!isRecord(entry) || !hasOnlyKeys(entry, ['skillId', 'version', 'required'])
      || typeof entry.skillId !== 'string' || !SKILL_ID_PATTERN.test(entry.skillId)
      || typeof entry.version !== 'string' || entry.version.length > 64 || !SEMVER_PATTERN.test(entry.version)
      || typeof entry.required !== 'boolean') {
      throw new Error('Agent Profile contains an invalid Skill reference.')
    }
    if (seen.has(entry.skillId)) throw new Error('Agent Profile contains a duplicate Skill reference.')
    seen.add(entry.skillId)
    return { skillId: entry.skillId, version: entry.version, required: entry.required }
  })
}

export function normalizeAgentProfileInput(value: unknown): Omit<AgentProfile, 'schemaVersion' | 'id' | 'projectId' | 'createdAt' | 'updatedAt'> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'name',
    'description',
    'allowedModes',
    'clientTargets',
    'workerPermissions',
    'skills',
    'toolRouterCallerSecretRefId',
  ])) {
    throw new Error('Agent Profile input contains unsupported fields.')
  }
  if (typeof value.name !== 'string' || value.name.trim().length === 0 || value.name.trim().length > 64
    || hasControlCharacters(value.name)) {
    throw new Error('Agent Profile name must contain 1–64 printable characters.')
  }
  const description = value.description === undefined ? '' : value.description
  if (typeof description !== 'string' || description.length > 512 || hasControlCharacters(description)) {
    throw new Error('Agent Profile description must be at most 512 printable characters.')
  }

  const allowedModes = value.allowedModes === undefined ? ['plan'] : value.allowedModes
  if (!Array.isArray(allowedModes) || allowedModes.length === 0 || allowedModes.length > 2
    || !allowedModes.includes('plan') || allowedModes.some((mode) => mode !== 'plan' && mode !== 'code')
    || new Set(allowedModes).size !== allowedModes.length) {
    throw new Error('Agent Profile must allow Plan Mode and may explicitly allow Code Mode.')
  }

  const clientTargets = value.clientTargets === undefined ? ['multi-ai-aggregator'] : value.clientTargets
  if (!Array.isArray(clientTargets) || clientTargets.length !== 1 || clientTargets[0] !== 'multi-ai-aggregator') {
    throw new Error('Only the Multi-AI Aggregator client target is supported in Agent Profile schema v1.')
  }

  const workerPermissions = normalizeToolPermissions(value.workerPermissions === undefined ? [] : value.workerPermissions)
  const skills = normalizeSkills(value.skills === undefined ? [] : value.skills)
  const secretRefId = value.toolRouterCallerSecretRefId === undefined ? null : value.toolRouterCallerSecretRefId
  if (secretRefId !== null && (typeof secretRefId !== 'string' || !UUID_PATTERN.test(secretRefId))) {
    throw new Error('Tool Router caller secret reference must be a UUID or null.')
  }
  if (allowedModes.includes('code')) {
    if (workerPermissions.length === 0 || secretRefId === null) {
      throw new Error('Code Mode requires explicit Worker tool permissions and a profile-scoped Tool Router caller secret reference.')
    }
  } else if (workerPermissions.length > 0 || secretRefId !== null) {
    throw new Error('Plan-only profiles cannot carry Worker tool permissions or a Tool Router caller secret reference.')
  }

  return {
    name: value.name.trim(),
    description: description.trim(),
    allowedModes: [...allowedModes] as AgentExecutionMode[],
    clientTargets: ['multi-ai-aggregator'],
    workerPermissions,
    skills,
    toolRouterCallerSecretRefId: secretRefId as string | null,
    executionPolicy: AGENT_PROFILE_EXECUTION_POLICY,
    approvalPolicy: AGENT_PROFILE_APPROVAL_POLICY,
  }
}

export function isAgentProfile(value: unknown): value is AgentProfile {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'schemaVersion', 'id', 'projectId', 'name', 'description', 'allowedModes', 'clientTargets',
    'workerPermissions', 'skills', 'toolRouterCallerSecretRefId', 'executionPolicy', 'approvalPolicy',
    'createdAt', 'updatedAt',
  ])) return false
  if (value.schemaVersion !== AGENT_PROFILE_SCHEMA_VERSION || typeof value.id !== 'string' || !UUID_PATTERN.test(value.id)
    || typeof value.projectId !== 'string' || !UUID_PATTERN.test(value.projectId)
    || !isIsoTimestamp(value.createdAt) || !isIsoTimestamp(value.updatedAt)) return false
  try {
    const normalized = normalizeAgentProfileInput({
      name: value.name,
      description: value.description,
      allowedModes: value.allowedModes,
      clientTargets: value.clientTargets,
      workerPermissions: value.workerPermissions,
      skills: value.skills,
      toolRouterCallerSecretRefId: value.toolRouterCallerSecretRefId,
    })
    return JSON.stringify(normalized.executionPolicy) === JSON.stringify(value.executionPolicy)
      && JSON.stringify(normalized.approvalPolicy) === JSON.stringify(value.approvalPolicy)
  } catch {
    return false
  }
}

export function isAgentProfileStoreDocument(value: unknown): value is AgentProfileStoreDocument {
  if (!isRecord(value) || !hasOnlyKeys(value, ['schemaVersion', 'projects'])
    || value.schemaVersion !== AGENT_PROFILE_SCHEMA_VERSION || !Array.isArray(value.projects)
    || value.projects.length > 256) return false

  const projectIds = new Set<string>()
  const projectRoots = new Set<string>()
  let totalProfiles = 0
  for (const project of value.projects) {
    if (!isRecord(project) || !hasOnlyKeys(project, ['id', 'rootPath', 'profiles'])
      || typeof project.id !== 'string' || !UUID_PATTERN.test(project.id)
      || typeof project.rootPath !== 'string' || !project.rootPath || !Array.isArray(project.profiles)
      || project.profiles.length > 64) return false
    const rootKey = project.rootPath
    if (projectIds.has(project.id) || projectRoots.has(rootKey)) return false
    projectIds.add(project.id)
    projectRoots.add(rootKey)
    totalProfiles += project.profiles.length
    if (totalProfiles > 1_024) return false
    const profileIds = new Set<string>()
    const profileNames = new Set<string>()
    for (const profile of project.profiles) {
      if (!isAgentProfile(profile) || profile.projectId !== project.id || profileIds.has(profile.id)) return false
      const nameKey = profile.name.toLocaleLowerCase()
      if (profileNames.has(nameKey)) return false
      profileIds.add(profile.id)
      profileNames.add(nameKey)
    }
  }
  return true
}
