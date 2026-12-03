import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

import type { AppSettings, ProjectDirectoryScan, ProjectMarkdownOptions, ProjectMarkdownResult, UpdaterActionResult, UpdaterInfo } from '../shared/types'
import type { ServiceDefinition, ServiceRuntimeSnapshot } from '../main/core/contracts'
import type { DependencyPlan } from '../main/core/dependency-engine'
import type { RuntimeServiceDetails, RuntimeServiceItem, RuntimeStartResult } from '../main/core/runtime-core'
import type { McpConnectionInput, McpConnectionSummary, McpRegistryPage, McpRegistryServer } from '../shared/mcp'
import type { LocalIntegrationId, LocalIntegrationStatus } from '../main/integrations/local-integrations'
import type {
  McpWorkersConnectionStatus,
  McpWorkersHealthStatus,
  McpWorkersInstanceCredentials,
  McpWorkersPackageProvisioningInput,
  McpWorkersPackageProvisioningOperation,
  McpWorkersPackageProvisioningPreview,
  McpWorkersSnapshot,
} from '../main/integrations/mcpworkers-client.js'
import type { SecretProviderEntry } from '../main/secrets/secret-provider.js'
import type { McpWorkersManagerRuntimeState } from '../main/integrations/mcpworkers-manager-runtime.js'
import type { KarakeepSourceSummary, StorageEntryMetadata, StorageFileContent, StorageListing, StorageSearchResult, StorageSourceSummary } from '../shared/storage.js'
import type { AgentProfile, AgentProfileInput } from '../shared/agent-profile.js'
import type { ToolRouterCallerSecretSummary } from '../shared/tool-router.js'


contextBridge.exposeInMainWorld('api', {
  openDirectory: () => ipcRenderer.invoke('openDirectory'),
  readFile: (filePath: string) => ipcRenderer.invoke('readFile', filePath),
  writeFile: (filePath: string, content: string) => ipcRenderer.invoke('writeFile', filePath, content),
  copyToClipboard: (text: string) => ipcRenderer.invoke('copyToClipboard', text),
  getSettings: () => ipcRenderer.invoke('getSettings'),
  saveSettings: (settings: Record<string, unknown>) => ipcRenderer.invoke('saveSettings', settings),
  resetSettings: () => ipcRenderer.invoke('resetSettings'),
  getAppVersion: () => ipcRenderer.invoke('getAppVersion'),
  openExternal: (url: string) => ipcRenderer.invoke('openExternal', url),
  walkDirectory: (dirPath: string, options?: { respectGitignore?: boolean }) => ipcRenderer.invoke('walkDirectory', dirPath, options),
  readFileContent: (filePath: string) => ipcRenderer.invoke('readFileContent', filePath),
  generateProjectMarkdown: (
    dirPath: string,
    options: ProjectMarkdownOptions,
    operationId?: string,
  ) =>
    ipcRenderer.invoke('generateProjectMarkdown', dirPath, options, operationId),
  abortOperation: (operationId: string) => ipcRenderer.invoke('abortOperation', operationId),
  onProjectMarkdownProgress: (
    callback: (payload: { operationId: string; processed: number; total: number }) => void,
  ) => {
    const handler = (_event: IpcRendererEvent, payload: { operationId: string; processed: number; total: number }) => {
      callback(payload)
    }
    ipcRenderer.on('project-markdown-progress', handler)
    return () => ipcRenderer.removeListener('project-markdown-progress', handler)
  },
  selectOutputFile: () => ipcRenderer.invoke('selectOutputFile'),
  selectXMindFile: () => ipcRenderer.invoke('selectXMindFile'),
  convertXMindToMarkdown: (xmindPath: string, operationId: string) =>
    ipcRenderer.invoke('convertXMindToMarkdown', xmindPath, operationId),
  cancelXMindConversion: (operationId: string) =>
    ipcRenderer.invoke('cancelXMindConversion', operationId),
  onXMindConversionProgress: (callback: (payload: { operationId: string; phase: 'extracting' | 'converting'; stage?: 'sheets' | 'parsing' | 'rendering'; processed: number; total: number; processedEntries: number; totalEntries: number }) => void) => {
    const handler = (_event: IpcRendererEvent, payload: { operationId: string; phase: 'extracting' | 'converting'; stage?: 'sheets' | 'parsing' | 'rendering'; processed: number; total: number; processedEntries: number; totalEntries: number }) => callback(payload)
    ipcRenderer.on('xmind-conversion-progress', handler)
    return () => ipcRenderer.removeListener('xmind-conversion-progress', handler)
  },
  selectXMindOutputFile: () => ipcRenderer.invoke('selectXMindOutputFile'),
  updater: {
    getInfo: () => ipcRenderer.invoke('updater:getInfo'),
    check: () => ipcRenderer.invoke('updater:check'),
    download: (): Promise<UpdaterActionResult> => ipcRenderer.invoke('updater:download'),
    cancelDownload: (): Promise<UpdaterActionResult> => ipcRenderer.invoke('updater:cancelDownload'),
    install: (): Promise<UpdaterActionResult> => ipcRenderer.invoke('updater:install'),
    onStatusChange: (callback: (payload: UpdaterInfo) => void) => {
      const handler = (_event: IpcRendererEvent, payload: UpdaterInfo) => {
        callback(payload)
      }
      ipcRenderer.on('updater:status', handler)
      return () => ipcRenderer.removeListener('updater:status', handler)
    },
  },
  mcp: {
    listConnections: (): Promise<McpConnectionSummary[]> => ipcRenderer.invoke('mcp:listConnections'),
    searchRegistry: (query: string, cursor?: string): Promise<McpRegistryPage> => ipcRenderer.invoke('mcp:searchRegistry', query, cursor),
    getRegistryServer: (name: string, version?: string): Promise<McpRegistryServer> => ipcRenderer.invoke('mcp:getRegistryServer', name, version),
    addConnection: (input: McpConnectionInput): Promise<McpConnectionSummary> => ipcRenderer.invoke('mcp:addConnection', input),
    connect: (id: string): Promise<McpConnectionSummary | null> => ipcRenderer.invoke('mcp:connect', id),
    disconnect: (id: string): Promise<McpConnectionSummary> => ipcRenderer.invoke('mcp:disconnect', id),
    removeConnection: (id: string): Promise<boolean> => ipcRenderer.invoke('mcp:removeConnection', id),
    selectWorkingDirectory: (): Promise<string | null> => ipcRenderer.invoke('mcp:selectWorkingDirectory'),
  },
  integrations: {
    getStatuses: (): Promise<{ projectsRoot: string; integrations: LocalIntegrationStatus[] }> => ipcRenderer.invoke('integrations:getStatuses'),
    setProjectsRoot: (directory: string): Promise<string> => ipcRenderer.invoke('integrations:setProjectsRoot', directory),
    selectProjectsRoot: (): Promise<string | null> => ipcRenderer.invoke('integrations:selectProjectsRoot'),
    selectMultiAggregatorExecutable: (): Promise<string | null> => ipcRenderer.invoke('integrations:selectMultiAggregatorExecutable'),
    clearMultiAggregatorExecutable: (): Promise<boolean> => ipcRenderer.invoke('integrations:clearMultiAggregatorExecutable'),
    start: (id: LocalIntegrationId): Promise<LocalIntegrationStatus> => ipcRenderer.invoke('integrations:start', id),
    stop: (id: LocalIntegrationId): Promise<LocalIntegrationStatus> => ipcRenderer.invoke('integrations:stop', id),
    connectToolRouter: (projectRoot: string, profileId: string): Promise<{ profileId: string; connected: true; toolCount: number; toolNames: string[] }> =>
      ipcRenderer.invoke('integrations:connectToolRouter', projectRoot, profileId),
    disconnectToolRouter: (profileId: string): Promise<{ profileId: string; disconnected: true }> =>
      ipcRenderer.invoke('integrations:disconnectToolRouter', profileId),
    getToolRouterStatus: (): Promise<{ profileIds: string[] }> => ipcRenderer.invoke('integrations:getToolRouterStatus'),
  },
  mcpWorkers: {
    getHealth: (): Promise<McpWorkersHealthStatus> => ipcRenderer.invoke('mcpworkers:getHealth'),
    selectKeePassDatabase: (): Promise<string | null> => ipcRenderer.invoke('mcpworkers:selectKeePassDatabase'),
    listKeePassEntries: (databasePath: string): Promise<SecretProviderEntry[]> => ipcRenderer.invoke('mcpworkers:listKeePassEntries', databasePath),
    getManagerRuntimeStatus: (): Promise<{ dataRoot: string | null; runtime: McpWorkersManagerRuntimeState }> => ipcRenderer.invoke('mcpworkers:getManagerRuntimeStatus'),
    selectManagerDataRoot: (): Promise<{ dataRoot: string | null; runtime: McpWorkersManagerRuntimeState } | null> => ipcRenderer.invoke('mcpworkers:selectManagerDataRoot'),
    startManager: (): Promise<McpWorkersManagerRuntimeState> => ipcRenderer.invoke('mcpworkers:startManager'),
    stopManager: (): Promise<McpWorkersManagerRuntimeState> => ipcRenderer.invoke('mcpworkers:stopManager'),
    getConnectionStatus: (): Promise<McpWorkersConnectionStatus> => ipcRenderer.invoke('mcpworkers:getConnectionStatus'),
    connect: (reference: { providerId: string; reference: Record<string, unknown> }): Promise<McpWorkersConnectionStatus> => ipcRenderer.invoke('mcpworkers:connect', reference),
    unlock: (): Promise<McpWorkersConnectionStatus> => ipcRenderer.invoke('mcpworkers:unlock'),
    disconnect: (): Promise<boolean> => ipcRenderer.invoke('mcpworkers:disconnect'),
    getCredentialClientStatus: (): Promise<McpWorkersConnectionStatus> => ipcRenderer.invoke('mcpworkers:getCredentialClientStatus'),
    connectCredentialClient: (reference: { providerId: string; reference: Record<string, unknown> }): Promise<McpWorkersConnectionStatus> => ipcRenderer.invoke('mcpworkers:connectCredentialClient', reference),
    unlockCredentialClient: (): Promise<McpWorkersConnectionStatus> => ipcRenderer.invoke('mcpworkers:unlockCredentialClient'),
    disconnectCredentialClient: (): Promise<boolean> => ipcRenderer.invoke('mcpworkers:disconnectCredentialClient'),
    getProvisioningClientStatus: (): Promise<McpWorkersConnectionStatus> => ipcRenderer.invoke('mcpworkers:getProvisioningClientStatus'),
    getProvisioningSnapshot: (): Promise<McpWorkersSnapshot> => ipcRenderer.invoke('mcpworkers:getProvisioningSnapshot'),
    connectProvisioningClient: (reference: { providerId: string; reference: Record<string, unknown> }): Promise<McpWorkersConnectionStatus> => ipcRenderer.invoke('mcpworkers:connectProvisioningClient', reference),
    unlockProvisioningClient: (): Promise<McpWorkersConnectionStatus> => ipcRenderer.invoke('mcpworkers:unlockProvisioningClient'),
    disconnectProvisioningClient: (): Promise<boolean> => ipcRenderer.invoke('mcpworkers:disconnectProvisioningClient'),
    preparePackageProvisioning: (input: McpWorkersPackageProvisioningInput): Promise<McpWorkersPackageProvisioningPreview> => ipcRenderer.invoke('mcpworkers:preparePackageProvisioning', input),
    approvePackageProvisioning: (operationId: string): Promise<{ approved: boolean; operation: McpWorkersPackageProvisioningOperation | null }> => ipcRenderer.invoke('mcpworkers:approvePackageProvisioning', operationId),
    discardPackageProvisioningApproval: (operationId: string): Promise<boolean> => ipcRenderer.invoke('mcpworkers:discardPackageProvisioningApproval', operationId),
    getPackageProvisioningOperation: (operationId: string): Promise<McpWorkersPackageProvisioningOperation> => ipcRenderer.invoke('mcpworkers:getPackageProvisioningOperation', operationId),
    checkHealth: (instanceId: string): Promise<unknown> => ipcRenderer.invoke('mcpworkers:checkHealth', instanceId),
    lifecycle: (instanceId: string, action: 'start' | 'stop' | 'restart'): Promise<unknown> => ipcRenderer.invoke('mcpworkers:lifecycle', instanceId, action),
    getInstanceCredentials: (instanceId: string): Promise<McpWorkersInstanceCredentials> => ipcRenderer.invoke('mcpworkers:getInstanceCredentials', instanceId),
    assignInstanceCredentials: (instanceId: string, revision: number, references: Record<string, string>): Promise<McpWorkersInstanceCredentials> => ipcRenderer.invoke('mcpworkers:assignInstanceCredentials', instanceId, revision, references),
  },

  storage: {
    getStatus: (): Promise<StorageSourceSummary | null> => ipcRenderer.invoke('storage:getStatus'),
    selectAndConnect: (): Promise<StorageSourceSummary | null> => ipcRenderer.invoke('storage:selectAndConnect'),
    disconnect: (): Promise<boolean> => ipcRenderer.invoke('storage:disconnect'),
    list: (relativePath?: string, limit?: number): Promise<StorageListing> => ipcRenderer.invoke('storage:list', relativePath, limit),
    search: (query: string, limit?: number): Promise<StorageSearchResult> => ipcRenderer.invoke('storage:search', query, limit),
    getMetadata: (relativePath: string): Promise<StorageEntryMetadata> => ipcRenderer.invoke('storage:getMetadata', relativePath),
    read: (relativePath: string): Promise<StorageFileContent> => ipcRenderer.invoke('storage:read', relativePath),
    karakeep: {
      getStatus: (): Promise<KarakeepSourceSummary | null> => ipcRenderer.invoke('storage:karakeep:getStatus'),
      connectWithSecretReference: (baseUrl: string, reference: { providerId: string; reference: Record<string, unknown> }): Promise<KarakeepSourceSummary> => ipcRenderer.invoke('storage:karakeep:connectWithSecretReference', baseUrl, reference),
      disconnect: (): Promise<boolean> => ipcRenderer.invoke('storage:karakeep:disconnect'),
    },
  },
  runtime: {
    selectExecutable: (): Promise<string | null> => ipcRenderer.invoke('runtime:selectExecutable'),
    selectWorkingDirectory: (): Promise<string | null> => ipcRenderer.invoke('runtime:selectWorkingDirectory'),
    listServices: (): Promise<RuntimeServiceItem[]> => ipcRenderer.invoke('runtime:listServices'),
    getServiceDetails: (serviceId: string): Promise<RuntimeServiceDetails> =>
      ipcRenderer.invoke('runtime:getServiceDetails', serviceId),
    getStartPlan: (serviceId: string): Promise<DependencyPlan> =>
      ipcRenderer.invoke('runtime:getStartPlan', serviceId),
    registerService: (definition: ServiceDefinition): Promise<ServiceDefinition> =>
      ipcRenderer.invoke('runtime:registerService', definition),
    executeStartPlan: (serviceId: string, approvedServiceIds: string[]): Promise<RuntimeStartResult> =>
      ipcRenderer.invoke('runtime:executeStartPlan', serviceId, approvedServiceIds),
    stopService: (serviceId: string): Promise<ServiceRuntimeSnapshot> =>
      ipcRenderer.invoke('runtime:stopService', serviceId),
    restartService: (serviceId: string): Promise<ServiceRuntimeSnapshot> =>
      ipcRenderer.invoke('runtime:restartService', serviceId),
    acknowledgeUnobservableStopped: (serviceId: string): Promise<ServiceRuntimeSnapshot> =>
      ipcRenderer.invoke('runtime:acknowledgeUnobservableStopped', serviceId, true),
    unregisterService: (serviceId: string): Promise<boolean> =>
      ipcRenderer.invoke('runtime:unregisterService', serviceId),
    getRecentEvents: (limit = 100): Promise<string[]> =>
      ipcRenderer.invoke('runtime:getRecentEvents', limit),
  },
  agentProfiles: {
    list: (projectRoot: string): Promise<AgentProfile[]> => ipcRenderer.invoke('agentProfiles:list', projectRoot),
    get: (projectRoot: string, profileId: string): Promise<AgentProfile | null> =>
      ipcRenderer.invoke('agentProfiles:get', projectRoot, profileId),
    create: (projectRoot: string, input: AgentProfileInput): Promise<AgentProfile> =>
      ipcRenderer.invoke('agentProfiles:create', projectRoot, input),
    update: (projectRoot: string, profileId: string, input: AgentProfileInput): Promise<AgentProfile> =>
      ipcRenderer.invoke('agentProfiles:update', projectRoot, profileId, input),
    delete: (projectRoot: string, profileId: string): Promise<boolean> =>
      ipcRenderer.invoke('agentProfiles:delete', projectRoot, profileId),
    provisionToolRouterCaller: (projectRoot: string, profileId: string): Promise<ToolRouterCallerSecretSummary> =>
      ipcRenderer.invoke('agentProfiles:provisionToolRouterCaller', projectRoot, profileId),
    revokeToolRouterCaller: (projectRoot: string, profileId: string): Promise<boolean> =>
      ipcRenderer.invoke('agentProfiles:revokeToolRouterCaller', projectRoot, profileId),
    getToolRouterCallerSummary: (projectRoot: string, profileId: string): Promise<ToolRouterCallerSecretSummary | null> =>
      ipcRenderer.invoke('agentProfiles:getToolRouterCallerSummary', projectRoot, profileId),
  },

})

declare global {
  interface Window {
    api: {
      openDirectory: () => Promise<string[]>
      readFile: (filePath: string) => Promise<string>
      writeFile: (filePath: string, content: string) => Promise<{ success: boolean }>
      copyToClipboard: (text: string) => Promise<{ success: boolean }>
      getSettings: () => Promise<AppSettings>
      saveSettings: (settings: Partial<AppSettings>) => Promise<{ success: boolean }>
      resetSettings: () => Promise<{ success: boolean }>
      getAppVersion: () => Promise<string>
      openExternal: (url: string) => Promise<{ success: boolean }>
      walkDirectory: (dirPath: string, options?: { respectGitignore?: boolean }) => Promise<ProjectDirectoryScan>
      readFileContent: (filePath: string) => Promise<string | null>
      generateProjectMarkdown: (
        dirPath: string,
        options: ProjectMarkdownOptions,
        operationId?: string,
      ) => Promise<ProjectMarkdownResult>
      selectOutputFile: () => Promise<string | null>
      selectXMindFile: () => Promise<string | null>
      convertXMindToMarkdown: (xmindPath: string, operationId: string) => Promise<{
        markdown: string
        title: string
        topicCount: number
        depth: number
        sheetsCount?: number
        warnings?: string[]
        hyperlinkCount?: number
        markerCount?: number
      }>
      cancelXMindConversion: (operationId: string) => Promise<{ success: boolean }>
      onXMindConversionProgress: (callback: (payload: { operationId: string; phase: 'extracting' | 'converting'; stage?: 'sheets' | 'parsing' | 'rendering'; processed: number; total: number; processedEntries: number; totalEntries: number }) => void) => () => void
      selectXMindOutputFile: () => Promise<string | null>
      abortOperation: (operationId: string) => Promise<{ success: boolean }>
      onProjectMarkdownProgress: (
        callback: (payload: { operationId: string; processed: number; total: number }) => void,

      ) => () => void
      agentProfiles: {
        list: (projectRoot: string) => Promise<AgentProfile[]>
        get: (projectRoot: string, profileId: string) => Promise<AgentProfile | null>
        create: (projectRoot: string, input: AgentProfileInput) => Promise<AgentProfile>
        update: (projectRoot: string, profileId: string, input: AgentProfileInput) => Promise<AgentProfile>
        delete: (projectRoot: string, profileId: string) => Promise<boolean>
        provisionToolRouterCaller: (projectRoot: string, profileId: string) => Promise<ToolRouterCallerSecretSummary>
        revokeToolRouterCaller: (projectRoot: string, profileId: string) => Promise<boolean>
        getToolRouterCallerSummary: (projectRoot: string, profileId: string) => Promise<ToolRouterCallerSecretSummary | null>
      }

      updater: {
        getInfo: () => Promise<UpdaterInfo>
        check: () => Promise<UpdaterInfo>
        download: () => Promise<UpdaterActionResult>
        cancelDownload: () => Promise<UpdaterActionResult>
        install: () => Promise<UpdaterActionResult>
        onStatusChange: (callback: (payload: UpdaterInfo) => void) => () => void
      }
      mcp: {
        listConnections: () => Promise<McpConnectionSummary[]>
        searchRegistry: (query: string, cursor?: string) => Promise<McpRegistryPage>
        getRegistryServer: (name: string, version?: string) => Promise<McpRegistryServer>
        addConnection: (input: McpConnectionInput) => Promise<McpConnectionSummary>
        connect: (id: string) => Promise<McpConnectionSummary | null>
        disconnect: (id: string) => Promise<McpConnectionSummary>
        removeConnection: (id: string) => Promise<boolean>
        selectWorkingDirectory: () => Promise<string | null>
      }
      integrations: {
        getStatuses: () => Promise<{ projectsRoot: string; integrations: LocalIntegrationStatus[] }>
        setProjectsRoot: (directory: string) => Promise<string>
        selectProjectsRoot: () => Promise<string | null>
        selectMultiAggregatorExecutable: () => Promise<string | null>
        start: (id: LocalIntegrationId) => Promise<LocalIntegrationStatus>
        stop: (id: LocalIntegrationId) => Promise<LocalIntegrationStatus>
        connectToolRouter: (projectRoot: string, profileId: string) => Promise<{ profileId: string; connected: true; toolCount: number; toolNames: string[] }>
        disconnectToolRouter: (profileId: string) => Promise<{ profileId: string; disconnected: true }>
        getToolRouterStatus: () => Promise<{ profileIds: string[] }>
      }
      mcpWorkers: {
        getHealth: () => Promise<McpWorkersHealthStatus>
        selectKeePassDatabase: () => Promise<string | null>
        listKeePassEntries: (databasePath: string) => Promise<SecretProviderEntry[]>
        getManagerRuntimeStatus: () => Promise<{ dataRoot: string | null; runtime: McpWorkersManagerRuntimeState }>
        selectManagerDataRoot: () => Promise<{ dataRoot: string | null; runtime: McpWorkersManagerRuntimeState } | null>
        startManager: () => Promise<McpWorkersManagerRuntimeState>
        stopManager: () => Promise<McpWorkersManagerRuntimeState>
        getConnectionStatus: () => Promise<McpWorkersConnectionStatus>
        connect: (reference: { providerId: string; reference: Record<string, unknown> }) => Promise<McpWorkersConnectionStatus>
        unlock: () => Promise<McpWorkersConnectionStatus>
        disconnect: () => Promise<boolean>

        getCredentialClientStatus: () => Promise<McpWorkersConnectionStatus>
        connectCredentialClient: (reference: { providerId: string; reference: Record<string, unknown> }) => Promise<McpWorkersConnectionStatus>
        unlockCredentialClient: () => Promise<McpWorkersConnectionStatus>
        disconnectCredentialClient: () => Promise<boolean>
        getProvisioningClientStatus: () => Promise<McpWorkersConnectionStatus>
        getProvisioningSnapshot: () => Promise<McpWorkersSnapshot>
        connectProvisioningClient: (reference: { providerId: string; reference: Record<string, unknown> }) => Promise<McpWorkersConnectionStatus>
        unlockProvisioningClient: () => Promise<McpWorkersConnectionStatus>
        disconnectProvisioningClient: () => Promise<boolean>
        preparePackageProvisioning: (input: McpWorkersPackageProvisioningInput) => Promise<McpWorkersPackageProvisioningPreview>
        approvePackageProvisioning: (operationId: string) => Promise<{ approved: boolean; operation: McpWorkersPackageProvisioningOperation | null }>
        discardPackageProvisioningApproval: (operationId: string) => Promise<boolean>
        getPackageProvisioningOperation: (operationId: string) => Promise<McpWorkersPackageProvisioningOperation>
        getSnapshot: () => Promise<McpWorkersSnapshot>
        checkHealth: (instanceId: string) => Promise<unknown>
        lifecycle: (instanceId: string, action: 'start' | 'stop' | 'restart') => Promise<unknown>
        getInstanceCredentials: (instanceId: string) => Promise<McpWorkersInstanceCredentials>
        assignInstanceCredentials: (instanceId: string, revision: number, references: Record<string, string>) => Promise<McpWorkersInstanceCredentials>
      }
      storage: {
        getStatus: () => Promise<StorageSourceSummary | null>
        selectAndConnect: () => Promise<StorageSourceSummary | null>
        disconnect: () => Promise<boolean>
        list: (relativePath?: string, limit?: number) => Promise<StorageListing>
        search: (query: string, limit?: number) => Promise<StorageSearchResult>
        getMetadata: (relativePath: string) => Promise<StorageEntryMetadata>
        read: (relativePath: string) => Promise<StorageFileContent>
        karakeep: {
          getStatus: () => Promise<KarakeepSourceSummary | null>
          connectWithSecretReference: (baseUrl: string, reference: { providerId: string; reference: Record<string, unknown> }) => Promise<KarakeepSourceSummary>
          disconnect: () => Promise<boolean>
        }
      }
      runtime: {
        selectExecutable: () => Promise<string | null>
        selectWorkingDirectory: () => Promise<string | null>
        listServices: () => Promise<RuntimeServiceItem[]>
        getServiceDetails: (serviceId: string) => Promise<RuntimeServiceDetails>
        getStartPlan: (serviceId: string) => Promise<DependencyPlan>
        registerService: (definition: ServiceDefinition) => Promise<ServiceDefinition>
        executeStartPlan: (serviceId: string, approvedServiceIds: string[]) => Promise<RuntimeStartResult>
        stopService: (serviceId: string) => Promise<ServiceRuntimeSnapshot>
        restartService: (serviceId: string) => Promise<ServiceRuntimeSnapshot>
        acknowledgeUnobservableStopped: (serviceId: string) => Promise<ServiceRuntimeSnapshot>
        unregisterService: (serviceId: string) => Promise<boolean>
        getRecentEvents: (limit?: number) => Promise<string[]>
      }
    }
  }
}

