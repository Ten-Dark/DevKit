import { dialog } from 'electron'
import { mainWindow } from '../window.js'
import type { LocalIntegrationId } from './local-integrations.js'
import { LocalIntegrationsManager } from './local-integrations.js'
import { MultiAggregatorManager } from './multiaggregator-manager.js'
import { McpWorkersClient } from './mcpworkers-client.js'
import { McpWorkersManagerRuntime } from './mcpworkers-manager-runtime.js'
import { McpWorkersManagerRuntimeConfigStore } from './mcpworkers-manager-config.js'
import { promptForSecureConsolePassword } from '../secrets/secure-console-prompt.js'
import { registerTrustedRuntimeIpcHandler } from '../core/secure-ipc.js'

function assertIntegrationId(value: unknown): asserts value is LocalIntegrationId {
  if (value !== 'multiaggregator') {
    throw new Error('Only the Multi-AI Aggregator desktop integration is managed through this interface. MCP lifecycle belongs to MCPWorkers.')
  }
}

export function registerLocalIntegrationHandlers(
  manager: LocalIntegrationsManager,
  multiAggregator: MultiAggregatorManager,
  resolveProfileCaller?: (projectRoot: string, profileId: string) => Promise<{ endpoint: string; callerToken: string }>,
): void {
  registerTrustedRuntimeIpcHandler('integrations:getStatuses', async () => {
    const snapshot = await manager.getStatuses()
    const multiAggregatorStatus = await multiAggregator.getStatus()
    return { ...snapshot, integrations: [...snapshot.integrations, multiAggregatorStatus] }
  })

  registerTrustedRuntimeIpcHandler('integrations:setProjectsRoot', async (_event, directory: unknown) => {
    return manager.setProjectsRoot(directory)
  })

  registerTrustedRuntimeIpcHandler('integrations:selectProjectsRoot', async () => {
    const options = { properties: ['openDirectory'] as Array<'openDirectory'> }
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options)
    return result.canceled ? null : result.filePaths[0] ?? null
  })

  registerTrustedRuntimeIpcHandler('integrations:selectMultiAggregatorExecutable', async () => {
    const options = {
      title: 'Select Multi-AI Aggregator executable',
      properties: ['openFile'] as Array<'openFile'>,
      filters: [{ name: 'Multi-AI Aggregator', extensions: ['exe'] }],
    }
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return null
    return multiAggregator.setExecutable(result.filePaths[0])
  })

  registerTrustedRuntimeIpcHandler('integrations:clearMultiAggregatorExecutable', async () => {
    return multiAggregator.clearExecutable()
  })

  registerTrustedRuntimeIpcHandler('integrations:start', async (_event, id: unknown) => {
    assertIntegrationId(id)
    return multiAggregator.start()
  })

  registerTrustedRuntimeIpcHandler('integrations:stop', async (_event, id: unknown) => {
    assertIntegrationId(id)
    return multiAggregator.stop()
  })

  if (resolveProfileCaller) {
    registerTrustedRuntimeIpcHandler('integrations:connectToolRouter', async (_event, projectRoot: unknown, profileId: unknown) => {
      if (typeof projectRoot !== 'string' || typeof profileId !== 'string') {
        throw new Error('Project root and Agent Profile ID are required.')
      }
      const credentials = await resolveProfileCaller(projectRoot, profileId)
      try {
        return await multiAggregator.connectToolRouter(profileId, credentials.endpoint, credentials.callerToken)
      } finally {
        credentials.callerToken = ''
      }
    })
    registerTrustedRuntimeIpcHandler('integrations:disconnectToolRouter', async (_event, profileId: unknown) => {
      if (typeof profileId !== 'string') throw new Error('Agent Profile ID is required.')
      return multiAggregator.disconnectToolRouter(profileId)
    })
    registerTrustedRuntimeIpcHandler('integrations:getToolRouterStatus', async () => {
      return multiAggregator.getToolRouterStatus()
    })
  }
}

export interface McpWorkersHandlerOptions {
  promptForPassword?: () => Promise<string>;
  credentialClient: McpWorkersClient;
  provisioningClient?: McpWorkersClient;
  managerRuntime?: McpWorkersManagerRuntime;
  managerConfig?: McpWorkersManagerRuntimeConfigStore;
}


export function registerMcpWorkersHandlers(
  client: McpWorkersClient,
  options: McpWorkersHandlerOptions,
): void {
  const promptForPassword = options.promptForPassword ?? promptForSecureConsolePassword;
  const credentialClient = options.credentialClient;

  registerTrustedRuntimeIpcHandler('mcpworkers:getHealth', async () => client.getHealth())
  registerTrustedRuntimeIpcHandler('mcpworkers:listKeePassEntries', async (_event, databasePath: unknown) => {
    if (typeof databasePath !== 'string') throw new Error('KeePassXC database path is required.')
    const password = await promptForPassword()
    return client.listKeePassEntries(databasePath, password)
  })
  registerTrustedRuntimeIpcHandler('mcpworkers:selectKeePassDatabase', async () => {
    const dialogOptions = {
      title: 'Select KeePassXC database',
      buttonLabel: 'Use database',
      properties: ['openFile'] as Array<'openFile'>,
      filters: [
        { name: 'KeePassXC databases', extensions: ['kdbx', 'kdb'] },
        { name: 'All files', extensions: ['*'] },
      ],
    }
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions)
    return result.canceled ? null : result.filePaths[0] ?? null
  })

  if (options.managerRuntime && options.managerConfig) {
    registerTrustedRuntimeIpcHandler('mcpworkers:getManagerRuntimeStatus', async () => {
      await options.managerRuntime!.refreshState()
      return {
        dataRoot: options.managerConfig!.getDataRoot(),
        runtime: options.managerRuntime!.getState(),
      }
    })
    registerTrustedRuntimeIpcHandler('mcpworkers:selectManagerDataRoot', async () => {
      const dialogOptions = {
        title: 'Choose the existing MCPWorkers storage folder',
        buttonLabel: 'Use this folder',
        properties: ['openDirectory'] as Array<'openDirectory'>,
      }
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions)
      const selectedPath = result.canceled ? null : result.filePaths[0] ?? null
      if (!selectedPath) return null
      await options.managerConfig!.setDataRoot(selectedPath)
      const runtime = await options.managerRuntime!.refreshState()
      return {
        dataRoot: options.managerConfig!.getDataRoot(),
        runtime,
      }
    })
    registerTrustedRuntimeIpcHandler('mcpworkers:startManager', async () => options.managerRuntime!.startOrAttach())
    registerTrustedRuntimeIpcHandler('mcpworkers:stopManager', async () => options.managerRuntime!.shutdown())
  }
  registerTrustedRuntimeIpcHandler('mcpworkers:getConnectionStatus', async () => client.getConnectionStatus())
  registerTrustedRuntimeIpcHandler('mcpworkers:connect', async (_event, reference: unknown) => {
    return client.connect(reference)
  })
  registerTrustedRuntimeIpcHandler('mcpworkers:unlock', async () => {
    const password = await promptForPassword()
    return client.unlock(password)
  })
  registerTrustedRuntimeIpcHandler('mcpworkers:disconnect', async () => client.disconnect())
  registerTrustedRuntimeIpcHandler('mcpworkers:getCredentialClientStatus', async () => credentialClient.getConnectionStatus())
  registerTrustedRuntimeIpcHandler('mcpworkers:connectCredentialClient', async (_event, reference: unknown) => {
    return credentialClient.connect(reference)
  })
  registerTrustedRuntimeIpcHandler('mcpworkers:unlockCredentialClient', async () => {
    const password = await promptForPassword()
    return credentialClient.unlock(password)
  })
  registerTrustedRuntimeIpcHandler('mcpworkers:disconnectCredentialClient', async () => credentialClient.disconnect())

  if (options.provisioningClient) {
    const provisioningClient = options.provisioningClient
    registerTrustedRuntimeIpcHandler('mcpworkers:getProvisioningClientStatus', async () => provisioningClient.getConnectionStatus())
    registerTrustedRuntimeIpcHandler('mcpworkers:connectProvisioningClient', async (_event, reference: unknown) => provisioningClient.connect(reference))
    registerTrustedRuntimeIpcHandler('mcpworkers:unlockProvisioningClient', async () => {
      const password = await promptForPassword()
      return provisioningClient.unlock(password)
    })
    registerTrustedRuntimeIpcHandler('mcpworkers:disconnectProvisioningClient', async () => provisioningClient.disconnect())
    registerTrustedRuntimeIpcHandler('mcpworkers:getProvisioningSnapshot', async () => provisioningClient.getSnapshot())
    registerTrustedRuntimeIpcHandler('mcpworkers:preparePackageProvisioning', async (_event, input: unknown) => {
      if (!input || typeof input !== 'object' || Array.isArray(input)
        || Object.keys(input).some((key) => !['definitionId', 'releaseTag', 'version', 'idempotencyKey'].includes(key))) {
        throw new Error('Package provisioning accepts only Definition ID, exact release tag, version and idempotency key.')
      }
      return provisioningClient.preparePackageProvisioning(input as Parameters<McpWorkersClient['preparePackageProvisioning']>[0])
    })
    registerTrustedRuntimeIpcHandler('mcpworkers:getPackageProvisioningOperation', async (_event, operationId: unknown) => {
      if (typeof operationId !== 'string') throw new Error('Package provisioning operation ID is required.')
      return provisioningClient.getPackageProvisioningOperation(operationId)
    })
    registerTrustedRuntimeIpcHandler('mcpworkers:discardPackageProvisioningApproval', async (_event, operationId: unknown) => {
      if (typeof operationId !== 'string') throw new Error('Package provisioning operation ID is required.')
      provisioningClient.discardPreparedPackageProvisioningApproval(operationId)
      return true
    })
    registerTrustedRuntimeIpcHandler('mcpworkers:approvePackageProvisioning', async (_event, operationId: unknown) => {
      if (typeof operationId !== 'string') throw new Error('Package provisioning operation ID is required.')
      const preview = provisioningClient.getPendingPackageProvisioningPreview(operationId)
      if (!preview) throw new Error('The one-time approval is not available in this DevKit session. Prepare a new package operation.')
      const dialogOptions = {
        type: 'warning' as const,
        title: 'Approve MCPWorkers package installation',
        message: 'Install ' + preview.definitionId + '@' + preview.version + '?',
        detail: [
          'Source: ' + preview.sourceRepository,
          'Release tag: ' + preview.releaseTag,
          'Target: ' + preview.target.os + '-' + preview.target.arch,
          'Manifest SHA-256: ' + preview.manifestSha256,
          'Archive SHA-256: ' + preview.archiveSha256,
          'Capabilities: ' + (preview.capabilities.join(', ') || 'none'),
          'Permissions: ' + (preview.permissions.join(', ') || 'none'),
          'Approval expires: ' + preview.expiresAt,
          '',
          'This installs an immutable package only. It will not register, configure, activate or start a Worker.',
        ].join(String.fromCharCode(10)),
        buttons: ['Install package', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      }
      let confirmation: Awaited<ReturnType<typeof dialog.showMessageBox>>
      try {
        confirmation = mainWindow
          ? await dialog.showMessageBox(mainWindow, dialogOptions)
          : await dialog.showMessageBox(dialogOptions)
      } catch (error) {
        provisioningClient.discardPreparedPackageProvisioningApproval(operationId)
        throw error
      }
      if (confirmation.response !== 0) return { approved: false, operation: null }
      try {
        const operation = await provisioningClient.commitPreparedPackageProvisioning(operationId)
        return { approved: true, operation }
      } catch (error) {
        provisioningClient.discardPreparedPackageProvisioningApproval(operationId)
        throw error
      }
    })
  }
  registerTrustedRuntimeIpcHandler('mcpworkers:getSnapshot', async () => client.getSnapshot())
  registerTrustedRuntimeIpcHandler('mcpworkers:getInstanceCredentials', async (_event, instanceId: unknown) => {
    if (typeof instanceId !== 'string') throw new Error('MCPWorkers Instance ID is required.')
    return credentialClient.getInstanceCredentials(instanceId)
  })
  registerTrustedRuntimeIpcHandler('mcpworkers:assignInstanceCredentials', async (_event, instanceId: unknown, revision: unknown, references: unknown) => {
    if (typeof instanceId !== 'string' || typeof revision !== 'number' || !references
      || typeof references !== 'object' || Array.isArray(references)
      || !Object.values(references).every((value) => typeof value === 'string')) {
      throw new Error('A valid Worker Instance, revision and KeePassXC reference map are required.')
    }
    return credentialClient.assignInstanceCredentials(instanceId, revision, references as Record<string, string>)
  })
  registerTrustedRuntimeIpcHandler('mcpworkers:checkHealth', async (_event, instanceId: unknown) => {
    if (typeof instanceId !== 'string') throw new Error('MCPWorkers Instance ID is required.')
    return client.checkInstanceHealth(instanceId)
  })
  registerTrustedRuntimeIpcHandler('mcpworkers:lifecycle', async (_event, instanceId: unknown, action: unknown) => {
    if (typeof instanceId !== 'string' || !['start', 'stop', 'restart'].includes(String(action))) {
      throw new Error('A valid MCPWorkers Instance ID and lifecycle action are required.')
    }
    return client.lifecycle(instanceId, action as 'start' | 'stop' | 'restart')
  })
}
