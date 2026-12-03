import { registerIpcHandler } from './ipc-registry.js'
import { AgentProfileStore } from './agent-profile-store.js'
import { normalizeAgentProfileInput, type AgentProfileInput } from '../shared/agent-profile.js'
import type { ToolRouterCallerProvisioner } from './integrations/tool-router-caller-provisioner.js'

export function registerAgentProfileHandlers(
  store: AgentProfileStore,
  callerProvisioner?: ToolRouterCallerProvisioner,
): void {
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
    const existing = await store.getProjectProfile(projectRoot, profileId)
    if (existing?.toolRouterCallerSecretRefId && callerProvisioner) {
      const normalized = normalizeAgentProfileInput(input)
      const permissionsChanged = JSON.stringify(existing.workerPermissions) !== JSON.stringify(normalized.workerPermissions)
      const callerReferenceChanged = existing.toolRouterCallerSecretRefId !== normalized.toolRouterCallerSecretRefId
      if (permissionsChanged || callerReferenceChanged || !normalized.allowedModes.includes('code')) {
        // Revoke first so a stale caller cannot retain permissions removed from the profile.
        await callerProvisioner.revoke(existing.toolRouterCallerSecretRefId)
      }
    }
    return await store.updateProjectProfile(projectRoot, profileId, input)
  })

  registerIpcHandler('agentProfiles:delete', async (_event, projectRoot: string, profileId: string) => {
    const existing = await store.getProjectProfile(projectRoot, profileId)
    if (existing?.toolRouterCallerSecretRefId && callerProvisioner) {
      // Keep the profile intact if runtime revocation cannot be confirmed.
      await callerProvisioner.revoke(existing.toolRouterCallerSecretRefId)
    }
    return await store.deleteProjectProfile(projectRoot, profileId)
  })

  if (callerProvisioner) {
    registerIpcHandler('agentProfiles:provisionToolRouterCaller', async (
      _event,
      projectRoot: string,
      profileId: string,
    ) => {
      const profile = await store.getProjectProfile(projectRoot, profileId)
      if (!profile) throw new Error('Agent Profile was not found in the selected project.')
      return await callerProvisioner.provision(profile)
    })

    registerIpcHandler('agentProfiles:revokeToolRouterCaller', async (
      _event,
      projectRoot: string,
      profileId: string,
    ) => {
      const profile = await store.getProjectProfile(projectRoot, profileId)
      if (!profile) throw new Error('Agent Profile was not found in the selected project.')
      if (!profile.toolRouterCallerSecretRefId) return false
      return await callerProvisioner.revoke(profile.toolRouterCallerSecretRefId)
    })

    registerIpcHandler('agentProfiles:getToolRouterCallerSummary', async (
      _event,
      projectRoot: string,
      profileId: string,
    ) => {
      const profile = await store.getProjectProfile(projectRoot, profileId)
      if (!profile) throw new Error('Agent Profile was not found in the selected project.')
      if (!profile.toolRouterCallerSecretRefId) return null
      return await callerProvisioner.getSummary(profile.toolRouterCallerSecretRefId)
    })
  }
}
