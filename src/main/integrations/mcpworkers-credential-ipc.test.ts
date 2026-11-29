import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { McpWorkersClient } from './mcpworkers-client.js'

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
}))

vi.mock('../core/secure-ipc.js', () => ({
  registerTrustedRuntimeIpcHandler: (channel: string, handler: (...args: unknown[]) => unknown) => {
    handlers.set(channel, handler)
  },
}))

vi.mock('electron', () => ({
  dialog: { showOpenDialog: vi.fn().mockResolvedValue({ canceled: true, filePaths: [] }) },
}))

vi.mock('../window.js', () => ({ mainWindow: null }))
vi.mock('../secrets/secure-console-prompt.js', () => ({
  promptForSecureConsolePassword: vi.fn().mockResolvedValue('test-only-password'),
}))

import { registerMcpWorkersHandlers } from './integration-ipc.js'

function createClient() {
  return {
    getHealth: vi.fn().mockResolvedValue({ state: 'reachable' }),
    listKeePassEntries: vi.fn().mockResolvedValue([]),
    selectKeePassDatabase: vi.fn().mockResolvedValue(null),
    getConnectionStatus: vi.fn().mockResolvedValue({
      state: 'connected',
      baseUrl: 'http://127.0.0.1:43127',
      detail: 'Authenticated.',
    }),
    connect: vi.fn().mockResolvedValue({
      state: 'connected',
      baseUrl: 'http://127.0.0.1:43127',
      detail: 'Authenticated.',
    }),
    unlock: vi.fn().mockResolvedValue({
      state: 'connected',
      baseUrl: 'http://127.0.0.1:43127',
      detail: 'Authenticated.',
    }),
    disconnect: vi.fn().mockResolvedValue(true),
    getSnapshot: vi.fn().mockResolvedValue({ definitions: [], instances: [] }),
    getInstanceCredentials: vi.fn().mockResolvedValue({ instanceId: 'instance-1', revision: 1, credentials: {}, targets: [] }),
    assignInstanceCredentials: vi.fn().mockResolvedValue({ instanceId: 'instance-1', revision: 2, credentials: {}, targets: [] }),
  }
}

async function invoke(channel: string, ...args: unknown[]) {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`Missing IPC handler: ${channel}`)
  return handler({}, ...args)
}

describe('MCPWorkers scoped credential IPC', () => {
  beforeEach(() => {
    handlers.clear()
  })

  it('routes credential reads and assignments through the dedicated client only', async () => {
    const defaultClient = createClient()
    const credentialClient = createClient()

    registerMcpWorkersHandlers(
      defaultClient as unknown as McpWorkersClient,
      { credentialClient: credentialClient as unknown as McpWorkersClient },
    )

    await invoke('mcpworkers:getInstanceCredentials', 'instance-1')
    await invoke('mcpworkers:assignInstanceCredentials', 'instance-1', 1, {
      'mcpServers.github.env.GITHUB_TOKEN': 'Dev Secrets/GitHub Token',
    })

    expect(credentialClient.getInstanceCredentials).toHaveBeenCalledWith('instance-1')
    expect(credentialClient.assignInstanceCredentials).toHaveBeenCalledWith('instance-1', 1, {
      'mcpServers.github.env.GITHUB_TOKEN': 'Dev Secrets/GitHub Token',
    })
    expect(defaultClient.getInstanceCredentials).not.toHaveBeenCalled()
    expect(defaultClient.assignInstanceCredentials).not.toHaveBeenCalled()
  })

  it('keeps normal connection operations on the original DevKit client', async () => {
    const defaultClient = createClient()
    const credentialClient = createClient()
    const reference = { providerId: 'keepassxc', reference: { entryPath: 'DevKit' } }

    registerMcpWorkersHandlers(
      defaultClient as unknown as McpWorkersClient,
      { credentialClient: credentialClient as unknown as McpWorkersClient },
    )

    await invoke('mcpworkers:connect', reference)
    await invoke('mcpworkers:connectCredentialClient', reference)

    expect(defaultClient.connect).toHaveBeenCalledWith(reference)
    expect(credentialClient.connect).toHaveBeenCalledWith(reference)
  })

  it('keeps credential-client unlock behind the main-process secure password prompt', async () => {
    const defaultClient = createClient()
    const credentialClient = createClient()
    const promptForPassword = vi.fn().mockResolvedValue('test-only-password')

    registerMcpWorkersHandlers(
      defaultClient as unknown as McpWorkersClient,
      {
        credentialClient: credentialClient as unknown as McpWorkersClient,
        promptForPassword,
      },
    )

    await invoke('mcpworkers:unlockCredentialClient')

    expect(promptForPassword).toHaveBeenCalledOnce()
    expect(credentialClient.unlock).toHaveBeenCalledWith('test-only-password')
    expect(defaultClient.unlock).not.toHaveBeenCalled()
  })
})
