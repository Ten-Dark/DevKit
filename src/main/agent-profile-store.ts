import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  AGENT_PROFILE_SCHEMA_VERSION,
  isAgentProfileStoreDocument,
  normalizeAgentProfileInput,
  type AgentProfile,
  type AgentProfileInput,
  type AgentProfileProject,
  type AgentProfileStoreDocument,
} from '../shared/agent-profile.js'
import { ensureSafeDirectory } from './workspace.js'

const MAX_STORE_BYTES = 2 * 1024 * 1024
const MAX_PROJECTS = 256
const MAX_PROFILES_PER_PROJECT = 64

function assertUuid(value: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('Agent Profile ID is invalid.')
  }
}
function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 32 || code === 127) return true
  }
  return false
}

function isNormalizedAbsolutePath(value: string): boolean {
  return path.isAbsolute(value) && path.resolve(value) === value
}

function pathKey(value: string): string {
  const normalized = path.normalize(value)
  return process.platform === 'win32' ? normalized.toLocaleLowerCase() : normalized
}
function hasUniqueProjectRoots(projects: AgentProfileProject[]): boolean {
  const roots = new Set<string>()
  for (const project of projects) {
    if (!isNormalizedAbsolutePath(project.rootPath)) return false
    const key = pathKey(project.rootPath)
    if (roots.has(key)) return false
    roots.add(key)
  }
  return true
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

async function canonicalizeProjectRoot(value: unknown): Promise<string> {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4_096 || !path.isAbsolute(value)
    || hasControlCharacters(value)) {
    throw new Error('Project root must be an absolute directory path.')
  }
  const resolved = path.resolve(value)
  const stat = await fs.lstat(resolved)
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error('Project root must be a real directory, not a symbolic link or file.')
  }
  return await fs.realpath(resolved)
}

function createEmptyStore(): AgentProfileStoreDocument {
  return { schemaVersion: AGENT_PROFILE_SCHEMA_VERSION, projects: [] }
}

export class AgentProfileStore {
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(private readonly storePath: string) {
    if (typeof storePath !== 'string' || !path.isAbsolute(storePath)) {
      throw new Error('Agent Profile store path must be absolute.')
    }
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(operation)
    this.writeQueue = result.then(() => undefined, () => undefined)
    return result
  }

  private async readStore(): Promise<AgentProfileStoreDocument> {
    await ensureSafeDirectory(path.dirname(this.storePath))
    let raw: string
    try {
      const stat = await fs.lstat(this.storePath)
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new Error('Agent Profile store must be a regular file.')
      }
      if (stat.size > MAX_STORE_BYTES) throw new Error('Agent Profile store exceeds the 2 MiB limit.')
      raw = await fs.readFile(this.storePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return createEmptyStore()
      throw error
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('Agent Profile store is corrupt; existing data was preserved.')
    }
    if (!isAgentProfileStoreDocument(parsed)
      || !hasUniqueProjectRoots(parsed.projects)) {
      throw new Error('Agent Profile store is invalid or uses an unsupported schema version; existing data was preserved.')
    }
    return parsed
  }


  private async writeStore(document: AgentProfileStoreDocument): Promise<void> {
    if (!isAgentProfileStoreDocument(document)
      || !hasUniqueProjectRoots(document.projects)) {
      throw new Error('Refusing to persist an invalid Agent Profile store.')
    }
    const serialized = JSON.stringify(document, null, 2)
    if (Buffer.byteLength(serialized, 'utf8') > MAX_STORE_BYTES) {
      throw new Error('Agent Profile store exceeds the 2 MiB limit.')
    }
    await ensureSafeDirectory(path.dirname(this.storePath))
    try {
      const stat = await fs.lstat(this.storePath)
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Agent Profile store destination must be a regular file.')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }

    const tempPath = path.join(
      path.dirname(this.storePath),
      `.${path.basename(this.storePath)}.${process.pid}.${randomUUID()}.tmp`,
    )
    try {
      await fs.writeFile(tempPath, serialized, { encoding: 'utf8', flag: 'wx' })
      await fs.rename(tempPath, this.storePath)
    } catch (error) {
      await fs.unlink(tempPath).catch(() => undefined)
      throw error
    }
  }

  async listProjects(): Promise<AgentProfileProject[]> {
    return clone((await this.readStore()).projects)
  }

  async listProfiles(projectRoot?: string): Promise<AgentProfile[]> {
    const store = await this.readStore()
    if (projectRoot === undefined) return clone(store.projects.flatMap((project) => project.profiles))
    const canonicalRoot = await canonicalizeProjectRoot(projectRoot)
    const project = store.projects.find((entry) => pathKey(entry.rootPath) === pathKey(canonicalRoot))
    return clone(project?.profiles ?? [])
  }

  async getProfile(profileId: string): Promise<AgentProfile | null> {
    assertUuid(profileId)
    const store = await this.readStore()
    for (const project of store.projects) {
      const profile = project.profiles.find((entry) => entry.id === profileId)
      if (profile) return clone(profile)
    }
    return null
  }

  async getProjectProfile(projectRoot: string, profileId: string): Promise<AgentProfile | null> {
    assertUuid(profileId)
    const canonicalRoot = await canonicalizeProjectRoot(projectRoot)
    const store = await this.readStore()
    const project = store.projects.find((entry) => pathKey(entry.rootPath) === pathKey(canonicalRoot))
    const profile = project?.profiles.find((entry) => entry.id === profileId)
    return profile ? clone(profile) : null
  }

  async createProfile(projectRoot: string, input: AgentProfileInput): Promise<AgentProfile> {
    return this.enqueue(async () => {
      const canonicalRoot = await canonicalizeProjectRoot(projectRoot)
      const normalized = normalizeAgentProfileInput(input)
      const store = await this.readStore()
      let project = store.projects.find((entry) => pathKey(entry.rootPath) === pathKey(canonicalRoot))
      if (!project) {
        if (store.projects.length >= MAX_PROJECTS) throw new Error(`Agent Profile project limit (${MAX_PROJECTS}) has been reached.`)
        project = { id: randomUUID(), rootPath: canonicalRoot, profiles: [] }
        store.projects.push(project)
      }
      if (project.profiles.length >= MAX_PROFILES_PER_PROJECT) {
        throw new Error(`Agent Profile limit (${MAX_PROFILES_PER_PROJECT}) has been reached for this project.`)
      }
      if (project.profiles.some((profile) => profile.name.toLocaleLowerCase() === normalized.name.toLocaleLowerCase())) {
        throw new Error('An Agent Profile with this name already exists for the project.')
      }

      const now = new Date().toISOString()
      const profile: AgentProfile = {
        schemaVersion: AGENT_PROFILE_SCHEMA_VERSION,
        id: randomUUID(),
        projectId: project.id,
        ...normalized,
        createdAt: now,
        updatedAt: now,
      }
      project.profiles.push(profile)
      await this.writeStore(store)
      return clone(profile)
    })
  }

  async updateProjectProfile(projectRoot: string, profileId: string, input: AgentProfileInput): Promise<AgentProfile> {
    return this.enqueue(async () => {
      assertUuid(profileId)
      const canonicalRoot = await canonicalizeProjectRoot(projectRoot)
      const normalized = normalizeAgentProfileInput(input)
      const store = await this.readStore()
      const project = store.projects.find((entry) => pathKey(entry.rootPath) === pathKey(canonicalRoot))
      const index = project?.profiles.findIndex((profile) => profile.id === profileId) ?? -1
      if (!project || index < 0) throw new Error('Agent Profile was not found in the selected project.')
      if (project.profiles.some((profile, candidateIndex) => candidateIndex !== index
        && profile.name.toLocaleLowerCase() === normalized.name.toLocaleLowerCase())) {
        throw new Error('An Agent Profile with this name already exists for the project.')
      }
      const previous = project.profiles[index]
      const updated: AgentProfile = { ...previous, ...normalized, updatedAt: new Date().toISOString() }
      project.profiles[index] = updated
      await this.writeStore(store)
      return clone(updated)
    })
  }

  async updateProfile(profileId: string, input: AgentProfileInput): Promise<AgentProfile> {
    return this.enqueue(async () => {
      const normalized = normalizeAgentProfileInput(input)
      const store = await this.readStore()
      for (const project of store.projects) {
        const index = project.profiles.findIndex((profile) => profile.id === profileId)
        if (index < 0) continue
        if (project.profiles.some((profile, candidateIndex) => candidateIndex !== index
          && profile.name.toLocaleLowerCase() === normalized.name.toLocaleLowerCase())) {
          throw new Error('An Agent Profile with this name already exists for the project.')
        }
        const previous = project.profiles[index]
        const updated: AgentProfile = {
          ...previous,
          ...normalized,
          updatedAt: new Date().toISOString(),
        }
        project.profiles[index] = updated
        await this.writeStore(store)
        return clone(updated)
      }
      throw new Error('Agent Profile was not found.')
    })
  }

  async deleteProjectProfile(projectRoot: string, profileId: string): Promise<boolean> {
    return this.enqueue(async () => {
      assertUuid(profileId)
      const canonicalRoot = await canonicalizeProjectRoot(projectRoot)
      const store = await this.readStore()
      const project = store.projects.find((entry) => pathKey(entry.rootPath) === pathKey(canonicalRoot))
      const index = project?.profiles.findIndex((profile) => profile.id === profileId) ?? -1
      if (!project || index < 0) return false
      project.profiles.splice(index, 1)
      await this.writeStore(store)
      return true
    })
  }

  async deleteProfile(profileId: string): Promise<boolean> {
    return this.enqueue(async () => {
      const store = await this.readStore()
      for (const project of store.projects) {
        const index = project.profiles.findIndex((profile) => profile.id === profileId)
        if (index < 0) continue
        project.profiles.splice(index, 1)
        await this.writeStore(store)
        return true
      }
      return false
    })
  }
}
