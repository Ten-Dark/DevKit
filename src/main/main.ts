import { app, BrowserWindow } from 'electron'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { McpWorkersClient, MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS } from './integrations/mcpworkers-client.js'
import { McpWorkersManagerRuntime, MCPWORKERS_MANAGER_SERVICE } from './integrations/mcpworkers-manager-runtime.js'
import { McpWorkersToolRouterRuntime, MCPWORKERS_TOOL_ROUTER_SERVICE } from './integrations/mcpworkers-tool-router-runtime.js'
import { createMcpWorkersToolRouterAdapter } from './integrations/mcpworkers-tool-router-adapter.js'
import { createMcpWorkersToolRouterUnlockBroker } from './integrations/mcpworkers-tool-router-unlock-broker.js'
import { createMcpWorkersManagerAdapter } from './integrations/mcpworkers-manager-adapter.js'
import { McpWorkersManagerRuntimeConfigStore } from './integrations/mcpworkers-manager-config.js'
import { createWindow } from './window.js'
import { migrateLegacySettings, registerSettingsHandlers } from './settings.js'
import { registerWindowHandlers } from './window.js'
import { registerXMindHandlers } from './xmind.js'
import { registerProjectMarkdownHandlers } from './project-markdown.js'
import { registerUpdaterHandlers, startPeriodicCheck, stopPeriodicCheck } from './updater/index.js'
import { bootstrapWorkspace, resolveWorkspacePaths } from './workspace.js'
import { RuntimeCore } from './core/runtime-core.js'
import { registerRuntimeHandlers } from './core/runtime-ipc.js'
import { AgentProfileStore } from './agent-profile-store.js'
import { registerAgentProfileHandlers } from './agent-profile-ipc.js'
import { ToolRouterCallerSecretStore } from './security/tool-router-caller-secret-store.js'
import { ToolRouterCallerCli, ToolRouterCallerProvisioner } from './integrations/tool-router-caller-provisioner.js'
import { McpHubManager } from './mcp/mcp-hub.js'

import { WindowsProcessControlProvider } from './core/windows-process-control-provider.js'
import { registerMcpHandlers } from './mcp/mcp-ipc.js'
import { LocalIntegrationsManager } from './integrations/local-integrations.js'
import { MultiAggregatorManager } from './integrations/multiaggregator-manager.js'
import { registerLocalIntegrationHandlers, registerMcpWorkersHandlers } from './integrations/integration-ipc.js'
import { ObsidianVaultStorageProvider } from './storage/storage-manager.js'
import { KarakeepStorageProvider } from './storage/karakeep-provider.js'
import { registerStorageHandlers } from './storage/storage-ipc.js'
import { SecretProviderRegistry } from './secrets/secret-provider.js'
import { KeePassXCProvider } from './secrets/keepassxc-provider.js'
import { promptForSecureConsolePassword } from './secrets/secure-console-prompt.js'
import { createKeePassXCUnlockGate } from './secrets/keepassxc-unlock-gate.js'


// Allow isolated/portable deployments to select a dedicated user-data directory.
// This must be applied before the single-instance lock and any persistent state access.
const configuredUserDataDirectory = process.env.DEVKIT_USER_DATA_DIR?.trim()
if (configuredUserDataDirectory) {
  app.setPath('userData', path.resolve(configuredUserDataDirectory))
}

// Acquire the process lock before registering IPC handlers or initializing
// persistent state. A second launch must not race workspace/config mutations.
const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  let runtimeInitialized = false
  let mcpHub: McpHubManager | undefined
  let secretProviders: SecretProviderRegistry | undefined
  let keepassxcProvider: KeePassXCProvider | undefined
  let ensureKeePassXCUnlocked: (() => Promise<void>) | undefined
  let mcpWorkersClient: McpWorkersClient | undefined
  let mcpWorkersCredentialClient: McpWorkersClient | undefined
  let mcpWorkersProvisioningClient: McpWorkersClient | undefined
  let mcpWorkersManagerRuntime: McpWorkersManagerRuntime | undefined
  let mcpWorkersToolRouterRuntime: McpWorkersToolRouterRuntime | undefined
  let mcpWorkersManagerConfig: McpWorkersManagerRuntimeConfigStore | undefined
  let allowQuitAfterMcpCleanup = false

  app.on('second-instance', () => {
    const mainWindow = BrowserWindow.getAllWindows()[0]
    if (!mainWindow) {
      if (runtimeInitialized) createWindow()
      return
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })

  registerSettingsHandlers()
  registerWindowHandlers()
  registerXMindHandlers()
  registerProjectMarkdownHandlers()
  registerUpdaterHandlers()

  // ------------------------------------------------------------------- diagnostics -----

  function logStartupError(err: unknown): void {
    const timestamp = new Date().toISOString()
    console.error('[' + timestamp + '] Electron main process startup error:')
    if (err instanceof Error) {
      console.error('  Message: ' + err.message)
      console.error('  Stack: ' + err.stack)
    } else {
      console.error('  Error: ' + String(err))
    }
  }
  app.whenReady().then(async () => {
    try {
      await bootstrapWorkspace()
      const agentProfileStore = new AgentProfileStore(path.join(resolveWorkspacePaths().config, 'agent-profiles.json'))
      await migrateLegacySettings()
      const runtime = new RuntimeCore()
      await runtime.initialize()
      registerRuntimeHandlers(runtime)
      const mcpProcessControl = process.platform === 'win32' ? new WindowsProcessControlProvider() : undefined
      mcpHub = new McpHubManager(undefined, {}, mcpProcessControl)
      await mcpHub.initialize()
      registerMcpHandlers(mcpHub)
      const localIntegrations = new LocalIntegrationsManager()
      const multiAggregator = new MultiAggregatorManager()
      await Promise.all([localIntegrations.initialize(), multiAggregator.initialize()])


      const storage = new ObsidianVaultStorageProvider()
      secretProviders = new SecretProviderRegistry()
      if (process.platform === 'win32') {
        try {
          const cliPath = execFileSync('where.exe', ['keepassxc-cli'], { encoding: 'utf8', windowsHide: true })
            .split(/\r?\n/).map((value) => value.trim()).find(Boolean)
          if (cliPath) {
            keepassxcProvider = new KeePassXCProvider({ cliPath })
            ensureKeePassXCUnlocked = createKeePassXCUnlockGate(keepassxcProvider, promptForSecureConsolePassword)
            secretProviders.register(keepassxcProvider)
          }
        } catch {
          // Provider remains unavailable when KeePassXC CLI is not installed or not on PATH.
        }
      }

      mcpWorkersClient = new McpWorkersClient({
        secretProviders,
        storePath: path.join(app.getPath('userData'), 'mcpworkers-connection.json'),
        expectedSecretEntryPath: MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS.workerManagement,
      })
      mcpWorkersCredentialClient = new McpWorkersClient({
        secretProviders,
        storePath: path.join(app.getPath('userData'), 'mcpworkers-credentials-connection.json'),
        expectedSecretEntryPath: MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS.credentials,
      })
      mcpWorkersProvisioningClient = new McpWorkersClient({
        secretProviders,
        storePath: path.join(app.getPath('userData'), 'mcpworkers-provisioning-connection.json'),
        expectedSecretEntryPath: MCPWORKERS_CLIENT_SECRET_ENTRY_PATHS.packageProvisioning,
      })
      mcpWorkersManagerConfig = new McpWorkersManagerRuntimeConfigStore(
        path.join(app.getPath('userData'), 'mcpworkers-manager-runtime.json'),
      )
      const configuredManagerDataRoot = process.env.DEVKIT_MCPWORKERS_DATA_ROOT
      const managerDataRootCandidates = configuredManagerDataRoot
        ? [configuredManagerDataRoot]
        : [
            !app.isPackaged ? path.resolve(app.getAppPath(), '..', 'MCPWorkers', '.mcpworkers') : null,
            path.join(app.getPath('home'), 'Projects', 'MCPWorkers', '.mcpworkers'),
          ].filter((candidate): candidate is string => Boolean(candidate))
      await mcpWorkersManagerConfig.initialize(managerDataRootCandidates)
      const toolRouterCallerSecrets = new ToolRouterCallerSecretStore(
        path.join(app.getPath('userData'), 'tool-router-caller-secrets.json'),
      )
      const toolRouterCallerEntryPath = app.isPackaged
        ? path.join(process.resourcesPath, 'mcpworkers-tool-router', 'main.js')
        : path.join(app.getAppPath(), 'dist-electron', 'mcpworkers-tool-router', 'main.js')
      const toolRouterCallerProvisioner = new ToolRouterCallerProvisioner(
        new ToolRouterCallerCli({
          entryPath: toolRouterCallerEntryPath,
          getDataRoot: () => mcpWorkersManagerConfig?.getDataRoot() ?? null,
        }),
        toolRouterCallerSecrets,
      )
      registerAgentProfileHandlers(agentProfileStore, toolRouterCallerProvisioner)
      registerLocalIntegrationHandlers(localIntegrations, multiAggregator, async (projectRoot, profileId) => {
        const profile = await agentProfileStore.getProjectProfile(projectRoot, profileId)
        if (!profile || !profile.allowedModes.includes('code') || !profile.toolRouterCallerSecretRefId) {
          throw new Error('A Code Mode Agent Profile with a provisioned Tool Router caller is required.')
        }
        if (!mcpWorkersToolRouterRuntime) throw new Error('MCPWorkers Tool Router Runtime is not initialized.')
        const startupPlan = await runtime.getStartPlan(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
        if (!startupPlan.canExecute) {
          throw new Error('Tool Router startup is blocked: ' + startupPlan.blockers.join(' '))
        }
        await runtime.executeStartPlan(MCPWORKERS_TOOL_ROUTER_SERVICE.id, startupPlan.toStart)
        if (mcpWorkersToolRouterRuntime.getState().state !== 'managed') {
          throw new Error(mcpWorkersToolRouterRuntime.getState().detail)
        }
        await toolRouterCallerProvisioner.provision(profile)
        return {
          endpoint: 'http://127.0.0.1:43128/mcp',
          callerToken: await toolRouterCallerProvisioner.resolveForAggregator(profile.toolRouterCallerSecretRefId),
        }
      })
      mcpWorkersManagerRuntime = new McpWorkersManagerRuntime({
        processManager: runtime.processManager,
        client: mcpWorkersClient,
        credentialBrokerHelperPath: app.isPackaged
          ? path.join(process.resourcesPath, 'native', 'DevKit.CredentialBroker.exe')
          : path.join(app.getAppPath(), 'resources', 'native', 'DevKit.CredentialBroker.exe'),
        resolveCredential: async (request) => {
          if (!keepassxcProvider || !ensureKeePassXCUnlocked || !mcpWorkersClient) {
            throw new Error('KeePassXC is unavailable. Configure KeePassXC before starting Workers that need credentials.')
          }
          await ensureKeePassXCUnlocked()
          return mcpWorkersClient.resolveWorkerCredential(request.reference)
        },

        resolveLaunchSpec: async () => {
          if (process.platform !== 'win32') return null

          const managerEntry = app.isPackaged
            ? path.join(process.resourcesPath, 'mcpworkers-manager', 'manager.mjs')
            : path.join(app.getAppPath(), 'dist-electron', 'mcpworkers-manager', 'manager.mjs')
          const configuredDataRoot = mcpWorkersManagerConfig?.getDataRoot()
          const environmentDataRoot = process.env.DEVKIT_MCPWORKERS_DATA_ROOT
          const developmentDataRoot = app.isPackaged
            ? undefined
            : path.resolve(app.getAppPath(), '..', 'MCPWorkers', '.mcpworkers')
          const dataRoot = configuredDataRoot || environmentDataRoot || developmentDataRoot
          if (!dataRoot) return null

          try {
            const [entryStat, rootStat] = await Promise.all([
              fs.lstat(managerEntry),
              fs.lstat(dataRoot),
            ])
            if (entryStat.isSymbolicLink() || !entryStat.isFile()
              || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return null

            const registryDirectory = path.join(dataRoot, 'registry')
            const registryPath = path.join(registryDirectory, 'registry.json')
            const authDirectory = path.join(dataRoot, 'auth')
            const authTokenPath = path.join(authDirectory, 'daemon.token')
            const [registryDirectoryStat, registryStat, authDirectoryStat, authTokenStat] = await Promise.all([
              fs.lstat(registryDirectory),
              fs.lstat(registryPath),
              fs.lstat(authDirectory).catch(() => null),
              fs.lstat(authTokenPath).catch(() => null),
            ])
            if (!registryDirectoryStat.isDirectory() || registryDirectoryStat.isSymbolicLink()
              || !registryStat.isFile() || registryStat.isSymbolicLink()
              || (authDirectoryStat && (!authDirectoryStat.isDirectory() || authDirectoryStat.isSymbolicLink()))
              || (authTokenStat && (!authTokenStat.isFile() || authTokenStat.isSymbolicLink()))) return null
          } catch {
            return null
          }

          return {
            executablePath: process.execPath,
            args: [managerEntry, 'serve'],
            workingDirectory: path.dirname(managerEntry),
            env: {
              ELECTRON_RUN_AS_NODE: '1',
              MCPWORKERS_DATA_ROOT: path.resolve(dataRoot),
              ...(process.env.MCPWORKERS_DAEMON_LOCK_PORT !== undefined
                ? { MCPWORKERS_DAEMON_LOCK_PORT: process.env.MCPWORKERS_DAEMON_LOCK_PORT }
                : {}),
            },
          }
        },
      })
      runtime.adapterRegistry.register(createMcpWorkersManagerAdapter(mcpWorkersManagerRuntime))
      const existingManagerService = await runtime.registry.get(MCPWORKERS_MANAGER_SERVICE.id)
      if (!existingManagerService) {
        await runtime.registerService(MCPWORKERS_MANAGER_SERVICE)
      } else if (existingManagerService.adapterId !== MCPWORKERS_MANAGER_SERVICE.adapterId) {
        throw new Error('The registered MCPWorkers Manager service uses an incompatible Runtime adapter.')
      }
      mcpWorkersToolRouterRuntime = new McpWorkersToolRouterRuntime({
        processManager: runtime.processManager,
        managerClient: mcpWorkersClient,
        managerConfig: mcpWorkersManagerConfig,
        createUnlockBroker: async () => {
          if (process.platform !== 'win32') {
            throw new Error('MCPWorkers Tool Router unlock handoff is supported only on Windows.')
          }
          const helperPath = app.isPackaged
            ? path.join(process.resourcesPath, 'native', 'DevKit.ToolRouterUnlockBroker.exe')
            : path.join(app.getAppPath(), 'resources', 'native', 'DevKit.ToolRouterUnlockBroker.exe')
          const helperStat = await fs.lstat(helperPath)
          if (!helperStat.isFile() || helperStat.isSymbolicLink()) {
            throw new Error('The packaged MCPWorkers Tool Router unlock helper is unavailable or unsafe.')
          }
          return createMcpWorkersToolRouterUnlockBroker({
            helperPath,
            promptForPassword: promptForSecureConsolePassword,
          })
        },
        resolveLaunchSpec: async (dataRoot, shutdownPipePath, unlockPipePath, unlockCapability) => {
          if (process.platform !== 'win32') return null

          const serviceEntry = app.isPackaged
            ? path.join(process.resourcesPath, 'mcpworkers-tool-router', 'service.mjs')
            : path.join(app.getAppPath(), 'dist-electron', 'mcpworkers-tool-router', 'service.mjs')
          const managerRuntimeDirectory = app.isPackaged
            ? path.join(process.resourcesPath, 'mcpworkers-worker-manager-runtime')
            : path.join(app.getAppPath(), 'dist-electron', 'mcpworkers-worker-manager-runtime')

          try {
            const [entryStat, runtimeRootStat, runtimeDistStat, runtimePackageStat, managerPathsStat, managerClientsStat, managerSecretsStat] = await Promise.all([
              fs.lstat(serviceEntry),
              fs.lstat(managerRuntimeDirectory),
              fs.lstat(path.join(managerRuntimeDirectory, 'dist')),
              fs.lstat(path.join(managerRuntimeDirectory, 'package.json')),
              fs.lstat(path.join(managerRuntimeDirectory, 'dist', 'paths.js')),
              fs.lstat(path.join(managerRuntimeDirectory, 'dist', 'external-clients.js')),
              fs.lstat(path.join(managerRuntimeDirectory, 'dist', 'secrets', 'manager.js')),
            ])
            if (!entryStat.isFile() || entryStat.isSymbolicLink()
              || !runtimeRootStat.isDirectory() || runtimeRootStat.isSymbolicLink()
              || !runtimeDistStat.isDirectory() || runtimeDistStat.isSymbolicLink()
              || !runtimePackageStat.isFile() || runtimePackageStat.isSymbolicLink()
              || !managerPathsStat.isFile() || managerPathsStat.isSymbolicLink()
              || !managerClientsStat.isFile() || managerClientsStat.isSymbolicLink()
              || !managerSecretsStat.isFile() || managerSecretsStat.isSymbolicLink()) return null

          } catch {
            return null
          }

          return {
            executablePath: process.execPath,
            args: [serviceEntry, 'serve'],
            workingDirectory: path.dirname(serviceEntry),
            env: {
              ELECTRON_RUN_AS_NODE: '1',
              MCPWORKERS_DATA_ROOT: dataRoot,
              MCPWORKERS_API_URL: 'http://127.0.0.1:43127',
              MCPWORKERS_TOOL_ROUTER_PORT: '43128',
              MCPWORKERS_WORKER_MANAGER_RUNTIME_DIR: managerRuntimeDirectory,
              DEVKIT_MCPWORKERS_TOOL_ROUTER_SHUTDOWN_PIPE: shutdownPipePath,
              DEVKIT_MCPWORKERS_TOOL_ROUTER_UNLOCK_PIPE: unlockPipePath,
              DEVKIT_MCPWORKERS_TOOL_ROUTER_UNLOCK_CAPABILITY: unlockCapability,
            },
          }
        },
      })
      runtime.adapterRegistry.register(createMcpWorkersToolRouterAdapter(mcpWorkersToolRouterRuntime))
      const existingToolRouterService = await runtime.registry.get(MCPWORKERS_TOOL_ROUTER_SERVICE.id)
      if (!existingToolRouterService) {
        await runtime.registerService(MCPWORKERS_TOOL_ROUTER_SERVICE)
      } else if (existingToolRouterService.adapterId !== MCPWORKERS_TOOL_ROUTER_SERVICE.adapterId
        || !existingToolRouterService.dependencies.some(dependency => dependency.serviceId === MCPWORKERS_MANAGER_SERVICE.id && dependency.required)
        || existingToolRouterService.readinessProbe?.url !== MCPWORKERS_TOOL_ROUTER_SERVICE.readinessProbe?.url) {
        throw new Error('The registered MCPWorkers Tool Router service uses an incompatible Runtime contract.')
      }
      registerMcpWorkersHandlers(mcpWorkersClient, {
        credentialClient: mcpWorkersCredentialClient,
        managerRuntime: mcpWorkersManagerRuntime,
        managerConfig: mcpWorkersManagerConfig,
      })


      const karakeep = new KarakeepStorageProvider(undefined, secretProviders)
      await Promise.all([storage.initialize(), karakeep.initialize()])
      registerStorageHandlers(storage, karakeep)

      runtimeInitialized = true
      createWindow()
      // Observe an existing external Manager at startup; managed launch is an explicit Services action.
      void mcpWorkersManagerRuntime.refreshState().then((state) => {
        if (state.state === 'blocked') {
          console.warn('[DevKit MCPWorkers] ' + state.detail)
        }
      }).catch((error: unknown) => {
        console.error('[DevKit MCPWorkers] Runtime startup failed:', error)
      })
      startPeriodicCheck(6)
    } catch (err) {
      logStartupError(err)
      // Do not expose a partially initialized workspace to the renderer.
      app.quit()
      return
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        try {
          createWindow()
        } catch (err) {
          logStartupError(err)
        }
      }
    })
  }).catch((err: unknown) => {
    logStartupError(err)
    app.quit()
  })

  app.on('before-quit', (event) => {
    stopPeriodicCheck()
    if (allowQuitAfterMcpCleanup) return
    event.preventDefault()
    void (async () => {
      try {
        await mcpHub?.closeAll()
      } catch (error) {
        console.error('[DevKit Runtime] Aggregator MCP session cleanup failed:', error)
      }

      let routerShutdownVerified = true
      try {
        const routerState = await mcpWorkersToolRouterRuntime?.shutdown()
        if (routerState?.state === 'blocked') {
          routerShutdownVerified = false
          console.error('[DevKit Runtime] Manager shutdown skipped because Tool Router ownership is unknown:', routerState.detail)
        }
      } catch (error) {
        routerShutdownVerified = false
        console.error('[DevKit Runtime] Tool Router shutdown failed; Manager was left running:', error)
      }

      if (routerShutdownVerified) {
        try {
          await mcpWorkersManagerRuntime?.shutdown()
        } catch (error) {
          console.error('[DevKit Runtime] MCPWorkers Manager shutdown failed:', error)
        }
      }

      mcpWorkersClient?.dispose()
      mcpWorkersCredentialClient?.dispose()
      mcpWorkersProvisioningClient?.dispose()
      await secretProviders?.dispose()
    })()
      .catch((error: unknown) => console.error('[DevKit Runtime] Could not complete managed shutdown:', error))
      .finally(() => {
        allowQuitAfterMcpCleanup = true
        app.quit()
      })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}

// Log uncaught exceptions in the main process
process.on('uncaughtException', (err) => {
  const timestamp = new Date().toISOString()
  console.error('[' + timestamp + '] Electron main process uncaught exception:')
  console.error(err)
})

process.on('unhandledRejection', (reason) => {
  const timestamp = new Date().toISOString()
  console.error('[' + timestamp + '] Electron main process unhandled rejection:')
  console.error('  Reason: ' + String(reason))
})
