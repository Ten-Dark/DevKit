import { registerIpcHandler } from './ipc-registry.js'
import { AgentProfileStore } from './agent-profile-store.js'
import type { AgentProfileInput } from '../shared/agent-profile.js'

export function registerAgentProfileHandlers(store: AgentProfileStore): void {
  registerIpcHandler('agentProfiles:list', async (_event, projectRoot: string) => {
    return await store.listProfiles(projectRoot)
  })

  registerIpcHandler('agentProfiles:get', async (_event, projectRoot: string, profileId: string) => {
    return await store.getProjectProfile(projectRoot, profileId)
  })

  registerIpcHandler('agentProfiles:create', async (_event, projectRoot: string, input: AgentProfileInput) => {
    return await store.createProfile(projectRoot, input)
  })

  registerIpcHandler('agentProfiles:update', async (
    _event,
    projectRoot: string,
    profileId: string,
    input: AgentProfileInput,
  ) => {
    return await store.updateProjectProfile(projectRoot, profileId, input)
  })

  registerIpcHandler('agentProfiles:delete', async (_event, projectRoot: string, profileId: string) => {
    return await store.deleteProjectProfile(projectRoot, profileId)
  })
}
