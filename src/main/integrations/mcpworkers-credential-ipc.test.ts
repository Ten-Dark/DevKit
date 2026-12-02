import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dialog } from 'electron'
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
  dialog: {
    showOpenDialog: vi.fn().mockResolvedValue({ canceled: true, filePaths: [] }),
    showMessageBox: vi.fn().mockResolvedValue({ response: 1, checkboxChecked: false }),
  },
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
    discardPreparedPackageProvisioningApproval: vi.fn(),
    getPendingPackageProvisioningPreview: vi.fn().mockReturnValue({
      definitionId: 'localmcp',
      version: '1.0.0',
      sourceRepository: 'Ten-Dark/LocalMCP',
      releaseTag: 'v1.0.0',
      target: { os: 'win32', arch: 'x64' },
      manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64),
      capabilities: ['mcp.tools'],
      permissions: [],
      expiresAt: '2026-12-01T23:59:00.000Z',
    }),
    preparePackageProvisioning: vi.fn().mockResolvedValue({ id: 'operation-1' }),
    commitPreparedPackageProvisioning: vi.fn().mockResolvedValue({ id: 'operation-1', state: 'installed' }),
    getPackageProvisioningOperation: vi.fn().mockResolvedValue({ id: 'operation-1', state: 'installed' }),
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
    vi.mocked(dialog.showMessageBox).mockReset().mockResolvedValue({ response: 1, checkboxChecked: false })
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

  it('routes provisioning operations through the dedicated client only', async () => {
    const defaultClient = createClient()
    const credentialClient = createClient()
    const provisioningClient = createClient()
    const input = {
      definitionId: 'localmcp',
      releaseTag: 'v1.0.0',
      version: '1.0.0',
      idempotencyKey: 'a'.repeat(32),
    }

    registerMcpWorkersHandlers(
      defaultClient as unknown as McpWorkersClient,
      {
        credentialClient: credentialClient as unknown as McpWorkersClient,
        provisioningClient: provisioningClient as unknown as McpWorkersClient,
      },
    )

    await invoke('mcpworkers:getProvisioningClientStatus')
    await invoke('mcpworkers:getProvisioningSnapshot')
    await invoke('mcpworkers:preparePackageProvisioning', input)

    expect(provisioningClient.getConnectionStatus).toHaveBeenCalledOnce()
    expect(provisioningClient.getSnapshot).toHaveBeenCalledOnce()
    expect(provisioningClient.preparePackageProvisioning).toHaveBeenCalledWith(input)
    expect(defaultClient.preparePackageProvisioning).not.toHaveBeenCalled()
    expect(credentialClient.preparePackageProvisioning).not.toHaveBeenCalled()
  })

  it('rejects unknown provisioning IPC fields before contacting the client', async () => {
    const provisioningClient = createClient()
    registerMcpWorkersHandlers(
      createClient() as unknown as McpWorkersClient,
      {
        credentialClient: createClient() as unknown as McpWorkersClient,
        provisioningClient: provisioningClient as unknown as McpWorkersClient,
      },
    )

    await expect(invoke('mcpworkers:preparePackageProvisioning', {
      definitionId: 'localmcp',
      releaseTag: 'v1.0.0',
      version: '1.0.0',
      idempotencyKey: 'a'.repeat(32),
      challenge: 'renderer-must-not-send-this',
    })).rejects.toThrow('accepts only Definition ID')

    expect(provisioningClient.preparePackageProvisioning).not.toHaveBeenCalled()
  })

  it('keeps approval in the Main Process and does not commit when the native dialog is cancelled', async () => {
    const provisioningClient = createClient()
    vi.mocked(dialog.showMessageBox).mockResolvedValue({ response: 1, checkboxChecked: false })

    registerMcpWorkersHandlers(
      createClient() as unknown as McpWorkersClient,
      {
        credentialClient: createClient() as unknown as McpWorkersClient,
        provisioningClient: provisioningClient as unknown as McpWorkersClient,
      },
    )

    const result = await invoke('mcpworkers:approvePackageProvisioning', 'operation-1')

    expect(result).toEqual({ approved: false, operation: null })
    expect(dialog.showMessageBox).toHaveBeenCalledOnce()
    expect(provisioningClient.commitPreparedPackageProvisioning).not.toHaveBeenCalled()
    const options = vi.mocked(dialog.showMessageBox).mock.calls[0]?.[0]
    expect(options?.detail).toContain('Manifest SHA-256:')
    expect(options?.detail).toContain('Archive SHA-256:')
    expect(options?.detail).not.toContain('challenge')
  })

  it('commits only after the native Main Process confirmation', async () => {
    const provisioningClient = createClient()
    vi.mocked(dialog.showMessageBox).mockResolvedValue({ response: 0, checkboxChecked: false })

    registerMcpWorkersHandlers(
      createClient() as unknown as McpWorkersClient,
      {
        credentialClient: createClient() as unknown as McpWorkersClient,
        provisioningClient: provisioningClient as unknown as McpWorkersClient,
      },
    )

    const result = await invoke('mcpworkers:approvePackageProvisioning', 'operation-1')

    expect(result).toEqual({
      approved: true,
      operation: { id: 'operation-1', state: 'installed' },
    })
    expect(provisioningClient.commitPreparedPackageProvisioning).toHaveBeenCalledWith('operation-1')
  })

  it('discards a prepared approval when the Renderer cancels the preview', async () => {
    const provisioningClient = createClient()
    registerMcpWorkersHandlers(
      createClient() as unknown as McpWorkersClient,
      {
        credentialClient: createClient() as unknown as McpWorkersClient,
        provisioningClient: provisioningClient as unknown as McpWorkersClient,
      },
    )

    await expect(invoke('mcpworkers:discardPackageProvisioningApproval', 'operation-1')).resolves.toBe(true)
    expect(provisioningClient.discardPreparedPackageProvisioningApproval).toHaveBeenCalledWith('operation-1')
  })


  it('discards pending approval material when the native confirmation dialog fails', async () => {
    const provisioningClient = createClient()
    vi.mocked(dialog.showMessageBox).mockRejectedValue(new Error('Native dialog unavailable.'))

    registerMcpWorkersHandlers(
      createClient() as unknown as McpWorkersClient,
      {
        credentialClient: createClient() as unknown as McpWorkersClient,
        provisioningClient: provisioningClient as unknown as McpWorkersClient,
      },
    )

    await expect(invoke('mcpworkers:approvePackageProvisioning', 'operation-1'))
      .rejects.toThrow('Native dialog unavailable.')
    expect(provisioningClient.discardPreparedPackageProvisioningApproval).toHaveBeenCalledWith('operation-1')
    expect(provisioningClient.commitPreparedPackageProvisioning).not.toHaveBeenCalled()
  })


  it('does not show an approval dialog when Main Process approval material is unavailable', async () => {
    const provisioningClient = createClient()
    provisioningClient.getPendingPackageProvisioningPreview.mockReturnValue(null)

    registerMcpWorkersHandlers(
      createClient() as unknown as McpWorkersClient,
      {
        credentialClient: createClient() as unknown as McpWorkersClient,
        provisioningClient: provisioningClient as unknown as McpWorkersClient,
      },
    )

    await expect(invoke('mcpworkers:approvePackageProvisioning', 'operation-1'))
      .rejects.toThrow('not available in this DevKit session')
    expect(dialog.showMessageBox).not.toHaveBeenCalled()
    expect(provisioningClient.commitPreparedPackageProvisioning).not.toHaveBeenCalled()
  })
})
