// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ServicesPage from './services'

const service = {
  id: 'local-api',
  name: 'Local API',
  version: '1.0.0',
  adapterId: 'process.local',
  owner: { kind: 'managed', resourceId: 'local-api' },
  capabilities: ['status', 'health', 'start', 'stop', 'restart', 'logs'],
  platforms: ['win32'],
  dependencies: [],
  config: {
    executablePath: 'C:/Tools/node.exe',
    workingDirectory: 'C:\\Projects\\api',
    args: ['server.js'],
  },
}

const stoppedItem = {
  service,
  snapshot: {
    serviceId: service.id,
    state: 'stopped',
    process: { state: 'absent', observedAt: new Date().toISOString(), identityVerified: false },
    healthChecks: [],
    observedAt: new Date().toISOString(),
  },
}

const runningItem = {
  service,
  snapshot: {
    ...stoppedItem.snapshot,
    state: 'running',
    process: { state: 'present', pid: 1234, observedAt: new Date().toISOString(), identityVerified: true },
  },
}

let runtimeApi: Record<string, ReturnType<typeof vi.fn>>
let mcpWorkersApi: Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => {
  runtimeApi = {
    listServices: vi.fn().mockResolvedValue([]),
    getServiceDetails: vi.fn().mockResolvedValue({
      service,
      snapshot: runningItem.snapshot,
      dependencies: [],
      dependents: [],
      recentEvents: [],
    }),
    getStartPlan: vi.fn().mockResolvedValue({
      targetServiceId: service.id,
      order: [service.id],
      toStart: [service.id],
      alreadyReady: [],
      shutdownOrder: [service.id],
      blockers: [],
      warnings: [],
      canExecute: true,
    }),
    registerService: vi.fn().mockResolvedValue(service),
    executeStartPlan: vi.fn().mockResolvedValue({
      startedServiceIds: [service.id],
      services: [runningItem],
    }),
    stopService: vi.fn().mockResolvedValue(stoppedItem.snapshot),
    restartService: vi.fn().mockResolvedValue(runningItem.snapshot),
    acknowledgeUnobservableStopped: vi.fn().mockResolvedValue(stoppedItem.snapshot),
    unregisterService: vi.fn().mockResolvedValue(true),
    getRecentEvents: vi.fn().mockResolvedValue([]),
    selectExecutable: vi.fn().mockResolvedValue(null),
    selectWorkingDirectory: vi.fn().mockResolvedValue(null),
  }
  mcpWorkersApi = {
    getConnectionStatus: vi.fn().mockResolvedValue({ state: 'disconnected', baseUrl: 'http://127.0.0.1:43127', detail: 'No MCPWorkers client credential is configured.' }),
    getCredentialClientStatus: vi.fn().mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', detail: 'Authenticated with the dedicated credential client.' }),
    getSnapshot: vi.fn().mockResolvedValue({ definitions: [], instances: [] }),
    connect: vi.fn().mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', clientId: 'devkit', detail: 'Authenticated with MCPWorkers API v1.' }),
    unlock: vi.fn().mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', clientId: 'devkit', detail: 'Authenticated with MCPWorkers API v1.' }),
    disconnect: vi.fn().mockResolvedValue(true),
    connectCredentialClient: vi.fn().mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', detail: 'Authenticated with the dedicated credential client.' }),
    unlockCredentialClient: vi.fn().mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', detail: 'Authenticated with the dedicated credential client.' }),
    disconnectCredentialClient: vi.fn().mockResolvedValue(true),
    getProvisioningClientStatus: vi.fn().mockResolvedValue({ state: 'disconnected', baseUrl: 'http://127.0.0.1:43127', detail: 'No package-provisioning credential is configured.' }),
    getProvisioningSnapshot: vi.fn().mockResolvedValue({ definitions: [], instances: [] }),
    connectProvisioningClient: vi.fn().mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', detail: 'Authenticated with the package-provisioning client.' }),
    unlockProvisioningClient: vi.fn().mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', detail: 'Authenticated with the package-provisioning client.' }),
    disconnectProvisioningClient: vi.fn().mockResolvedValue(true),
    preparePackageProvisioning: vi.fn(),
    approvePackageProvisioning: vi.fn(),
    discardPackageProvisioningApproval: vi.fn().mockResolvedValue(true),
    getPackageProvisioningOperation: vi.fn(),
    checkHealth: vi.fn().mockResolvedValue({ state: 'healthy' }),
    lifecycle: vi.fn().mockResolvedValue({}),
    getInstanceCredentials: vi.fn().mockResolvedValue({ instanceId: '00000000-0000-4000-8000-000000000001', revision: 4, credentials: {}, targets: [] }),
    assignInstanceCredentials: vi.fn().mockResolvedValue({ instanceId: '00000000-0000-4000-8000-000000000001', revision: 5, credentials: {}, targets: [] }),
    selectKeePassDatabase: vi.fn().mockResolvedValue('C:\\KeePass\\vault.kdbx'),
    listKeePassEntries: vi.fn().mockResolvedValue([{ path: 'Dev Secrets/MCPWorkers/DevKit', title: 'DevKit', groupPath: 'Dev Secrets/MCPWorkers' }]),
    getHealth: vi.fn().mockResolvedValue({
      state: 'reachable',
      baseUrl: 'http://127.0.0.1:43127',
      apiVersion: 1,
      detail: 'Manager API is reachable.',
    }),
    getManagerRuntimeStatus: vi.fn().mockResolvedValue({
      dataRoot: null,
      runtime: { state: 'external', ownership: 'external', detail: 'A compatible external Manager is attached.' },
    }),
    selectManagerDataRoot: vi.fn().mockResolvedValue(null),
    startManager: vi.fn().mockResolvedValue({
      state: 'external', ownership: 'external', detail: 'A compatible external Manager is attached.',
    }),
    stopManager: vi.fn().mockResolvedValue({
      state: 'external', ownership: 'external', detail: 'External Manager remains running.',
    }),
  }
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { runtime: runtimeApi, mcpWorkers: mcpWorkersApi, copyToClipboard: vi.fn().mockResolvedValue(true) },

  })
  Object.defineProperty(window, 'confirm', { configurable: true, writable: true, value: vi.fn(() => true) })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Services page', () => {
  it('renders an empty state when no services are registered', async () => {
    render(<ServicesPage />)
    expect(await screen.findByText('No additional Runtime services registered.')).toBeTruthy()
    expect(screen.getByText(/Register a local service/)).toBeTruthy()
  })

  it('shows MCPWorkers API liveness without claiming authenticated connection', async () => {
    render(<ServicesPage />)
    expect(await screen.findByText('API v1 reachable')).toBeTruthy()
    expect(screen.getByText(/No MCPWorkers client credential is configured/)).toBeTruthy()
    expect(mcpWorkersApi.getHealth).toHaveBeenCalledOnce()
  })

  it('renders the package provisioning panel with a separate scoped client status', async () => {
    render(<ServicesPage />)
    expect(await screen.findByText('Dedicated provisioning client')).toBeTruthy()
    expect(screen.getByText('Worker package provisioning')).toBeTruthy()
    expect(mcpWorkersApi.getProvisioningClientStatus).toHaveBeenCalledOnce()
    expect(mcpWorkersApi.getProvisioningSnapshot).not.toHaveBeenCalled()
  })

  it('loads Worker Definitions only after the dedicated provisioning client is authenticated', async () => {
    mcpWorkersApi.getProvisioningClientStatus.mockResolvedValue({
      state: 'connected',
      baseUrl: 'http://127.0.0.1:43127',
      detail: 'Authenticated with the package-provisioning client.',
    })
    mcpWorkersApi.getProvisioningSnapshot.mockResolvedValue({
      definitions: [{ id: 'localmcp', name: 'LocalMCP', definitionVersion: '1.0.0', capabilities: ['mcp.tools'], platforms: ['win32-x64'] }],
      instances: [],
    })

    render(<ServicesPage />)
    expect(await screen.findByRole('option', { name: 'LocalMCP (localmcp)' })).toBeTruthy()
    expect(mcpWorkersApi.getProvisioningSnapshot).toHaveBeenCalledOnce()
    expect(mcpWorkersApi.getSnapshot).not.toHaveBeenCalled()
  })

  it('prepares an immutable package preview without exposing approval material', async () => {
    mcpWorkersApi.getProvisioningClientStatus.mockResolvedValue({
      state: 'connected',
      baseUrl: 'http://127.0.0.1:43127',
      detail: 'Authenticated with the package-provisioning client.',
    })
    mcpWorkersApi.getProvisioningSnapshot.mockResolvedValue({
      definitions: [{ id: 'localmcp', name: 'LocalMCP', definitionVersion: '1.0.0', capabilities: ['mcp.tools'], platforms: ['win32-x64'] }],
      instances: [],
    })
    mcpWorkersApi.preparePackageProvisioning.mockResolvedValue({
      id: 'operation-1',
      state: 'awaiting-approval',
      contractVersion: '1',
      definitionId: 'localmcp',
      sourceRepository: 'Ten-Dark/LocalMCP',
      releaseTag: 'v1.0.0',
      version: '1.0.0',
      target: { os: 'win32', arch: 'x64' },
      manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64),
      capabilities: ['mcp.tools'],
      permissions: [],
      operationDigest: 'c'.repeat(64),
      expiresAt: '2026-12-02T00:00:00.000Z',
      createdAt: '2026-12-01T23:00:00.000Z',
    })

    render(<ServicesPage />)
    await screen.findByRole('option', { name: 'LocalMCP (localmcp)' })
    fireEvent.change(screen.getByPlaceholderText('v1.2.3'), { target: { value: 'v1.0.0' } })
    fireEvent.change(screen.getByPlaceholderText('1.2.3'), { target: { value: '1.0.0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Prepare package' }))

    expect(await screen.findByText('Review immutable package identity')).toBeTruthy()
    expect(screen.getByText('a'.repeat(64))).toBeTruthy()
    expect(screen.getByText('b'.repeat(64))).toBeTruthy()
    expect(screen.queryByText('secret-approval-challenge')).toBeNull()
    expect(mcpWorkersApi.preparePackageProvisioning.mock.results[0]?.value).not.toHaveProperty('challenge')
    expect(mcpWorkersApi.preparePackageProvisioning).toHaveBeenCalledWith(expect.objectContaining({
      definitionId: 'localmcp',
      releaseTag: 'v1.0.0',
      version: '1.0.0',
    }))

    fireEvent.click(screen.getByRole('button', { name: 'Cancel preview' }))
    await waitFor(() => expect(mcpWorkersApi.discardPackageProvisioningApproval).toHaveBeenCalledWith('operation-1'))
    expect(screen.queryByText('Review immutable package identity')).toBeNull()
  })

  it('completes the approved package flow and reports install-only semantics', async () => {
    mcpWorkersApi.getProvisioningClientStatus.mockResolvedValue({
      state: 'connected',
      baseUrl: 'http://127.0.0.1:43127',
      detail: 'Authenticated with the package-provisioning client.',
    })
    mcpWorkersApi.getProvisioningSnapshot.mockResolvedValue({
      definitions: [{ id: 'localmcp', name: 'LocalMCP', definitionVersion: '1.0.0', capabilities: ['mcp.tools'], platforms: ['win32-x64'] }],
      instances: [],
    })
    mcpWorkersApi.preparePackageProvisioning.mockResolvedValue({
      id: 'operation-1',
      state: 'awaiting-approval',
      contractVersion: '1',
      definitionId: 'localmcp',
      sourceRepository: 'Ten-Dark/MCPWorkers',
      releaseTag: 'localmcp-v0.3.10',
      version: '0.3.10',
      target: { os: 'win32', arch: 'x64' },
      manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64),
      capabilities: ['mcp.tools'],
      permissions: [],
      operationDigest: 'c'.repeat(64),
      expiresAt: '2026-12-03T00:00:00.000Z',
      createdAt: '2026-12-02T00:00:00.000Z',
    })
    mcpWorkersApi.approvePackageProvisioning.mockResolvedValue({
      approved: true,
      operation: {
        id: 'operation-1',
        state: 'installed',
        definitionId: 'localmcp',
        version: '0.3.10',
        result: {
          packageRef: 'localmcp@0.3.10',
          fileCount: 3701,
          totalBytes: 17722614,
          commitSha: '66a4648ac97e6491605e4f8873442c0cda83ea65',
        },
      },
    })

    render(<ServicesPage />)
    await screen.findByRole('option', { name: 'LocalMCP (localmcp)' })
    fireEvent.change(screen.getByPlaceholderText('v1.2.3'), { target: { value: 'localmcp-v0.3.10' } })
    fireEvent.change(screen.getByPlaceholderText('1.2.3'), { target: { value: '0.3.10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Prepare package' }))
    await screen.findByText('Review immutable package identity')

    fireEvent.click(screen.getByRole('button', { name: 'Approve & install' }))

    expect(await screen.findByText('Immutable package installed. No Worker Instance was registered or started.')).toBeTruthy()
    expect(mcpWorkersApi.approvePackageProvisioning).toHaveBeenCalledWith('operation-1')
    expect(screen.getAllByText('localmcp@0.3.10')).toHaveLength(2)
    expect(screen.getByText('installed')).toBeTruthy()
    expect(mcpWorkersApi.lifecycle).not.toHaveBeenCalled()
  })

  it('clears a failed approval preview and refreshes the Manager operation instead of allowing a retry', async () => {
    mcpWorkersApi.getProvisioningClientStatus.mockResolvedValue({
      state: 'connected',
      baseUrl: 'http://127.0.0.1:43127',
      detail: 'Authenticated with the package-provisioning client.',
    })
    mcpWorkersApi.getProvisioningSnapshot.mockResolvedValue({
      definitions: [{ id: 'localmcp', name: 'LocalMCP', definitionVersion: '1.0.0', capabilities: ['mcp.tools'], platforms: ['win32-x64'] }],
      instances: [],
    })
    mcpWorkersApi.preparePackageProvisioning.mockResolvedValue({
      id: 'operation-1',
      state: 'awaiting-approval',
      contractVersion: '1',
      definitionId: 'localmcp',
      sourceRepository: 'Ten-Dark/LocalMCP',
      releaseTag: 'v1.0.0',
      version: '1.0.0',
      target: { os: 'win32', arch: 'x64' },
      manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64),
      capabilities: ['mcp.tools'],
      permissions: [],
      operationDigest: 'c'.repeat(64),
      expiresAt: '2026-12-02T00:00:00.000Z',
      createdAt: '2026-12-01T23:00:00.000Z',
    })
    mcpWorkersApi.approvePackageProvisioning.mockRejectedValue(new Error('Package commit was not confirmed.'))
    mcpWorkersApi.getPackageProvisioningOperation.mockResolvedValue({
      id: 'operation-1',
      state: 'reconciliation-required',
      definitionId: 'localmcp',
      sourceRepository: 'Ten-Dark/LocalMCP',
      releaseTag: 'v1.0.0',
      version: '1.0.0',
      target: { os: 'win32', arch: 'x64' },
      manifestSha256: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64),
      createdAt: '2026-12-01T23:00:00.000Z',
      updatedAt: '2026-12-01T23:01:00.000Z',
    })

    render(<ServicesPage />)
    await screen.findByRole('option', { name: 'LocalMCP (localmcp)' })
    fireEvent.change(screen.getByPlaceholderText('v1.2.3'), { target: { value: 'v1.0.0' } })
    fireEvent.change(screen.getByPlaceholderText('1.2.3'), { target: { value: '1.0.0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Prepare package' }))
    await screen.findByText('Review immutable package identity')
    fireEvent.click(screen.getByRole('button', { name: 'Approve & install' }))

    expect(await screen.findByText('reconciliation-required')).toBeTruthy()
    expect(screen.queryByText('Review immutable package identity')).toBeNull()
    expect(mcpWorkersApi.getPackageProvisioningOperation).toHaveBeenCalledWith('operation-1')
    expect(mcpWorkersApi.approvePackageProvisioning).toHaveBeenCalledOnce()
  })

  it('shows external Manager ownership and never offers to stop an external process', async () => {
    render(<ServicesPage />)
    expect(await screen.findByText(/Runtime ownership: External — attached/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Shutdown DevKit-owned' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/DevKit never stops an externally owned Manager/)).toBeTruthy()
  })

  it('selects a KeePassXC database through the native picker and keeps the master password out of Renderer IPC', async () => {
    render(<ServicesPage />)
    const connect = await screen.findByRole('button', { name: 'Connect in secure prompt' })
    expect((connect as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Browse'))
    await waitFor(() => expect(mcpWorkersApi.selectKeePassDatabase).toHaveBeenCalledOnce())
    await waitFor(() => expect(mcpWorkersApi.listKeePassEntries).toHaveBeenCalledWith('C:\\KeePass\\vault.kdbx'))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Dev Secrets/MCPWorkers/DevKit' } })
    fireEvent.click(connect)
    await waitFor(() => expect(mcpWorkersApi.connect).toHaveBeenCalledWith({
      providerId: 'keepassxc',
      reference: {
        databasePath: 'C:\\KeePass\\vault.kdbx',
        entryPath: 'Dev Secrets/MCPWorkers/DevKit',
        attribute: 'Password',
      },
    }))
    expect(mcpWorkersApi.connect.mock.calls[0]).toHaveLength(1)
  })

  it('clears a saved MCPWorkers reference without stopping any Worker Instance', async () => {
    mcpWorkersApi.getConnectionStatus.mockResolvedValue({ state: 'configured', baseUrl: 'http://127.0.0.1:43127', detail: 'KeePassXC client credential is configured. Unlock to authenticate.' })
    render(<ServicesPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Clear saved connection' }))
    await waitFor(() => expect(mcpWorkersApi.disconnect).toHaveBeenCalledOnce())
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('No workers will be stopped or changed'))
    expect(mcpWorkersApi.lifecycle).not.toHaveBeenCalled()
  })

  it('runs an explicit Worker health check and reports its result in the visible page status', async () => {
    const instance = {
      instanceId: '00000000-0000-4000-8000-000000000001',
      definitionId: 'localmcp',
      installedVersion: '1.0.0',
      enabled: true,
      runtimeState: 'stopped',
      healthState: 'unknown',
      role: 'none',
      priority: 0,
      verifiedCapabilities: [],
      lastError: null,
    }
    mcpWorkersApi.getConnectionStatus.mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', clientId: 'devkit', detail: 'Authenticated with MCPWorkers API v1.' })
    mcpWorkersApi.getSnapshot.mockResolvedValue({ definitions: [{ id: 'localmcp', name: 'LocalMCP', definitionVersion: '1.0.0', capabilities: [], platforms: ['win32-x64'] }], instances: [instance] })
    mcpWorkersApi.checkHealth.mockResolvedValue({
      state: 'degraded',
      checkedAt: '2026-11-28T00:00:00.000Z',
      latencyMs: 42,
      checks: [
        { id: 'local-http-runtime', state: 'unhealthy', message: 'LocalMCP HTTP runtime is missing or unhealthy' },
        { id: 'http-port-ownership', state: 'healthy', message: 'HTTP port is available' },
      ],
    })
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Check health' }))

    await waitFor(() => expect(mcpWorkersApi.checkHealth).toHaveBeenCalledWith(instance.instanceId))
    expect((await screen.findByRole('status')).textContent).toContain('Health check completed for LocalMCP: degraded.')
    expect(screen.getByLabelText('Health check details for LocalMCP').textContent).toContain('LocalMCP HTTP runtime is missing or unhealthy')
    expect(screen.getByLabelText('Health check details for LocalMCP').textContent).toContain('42 ms')
  })


  it('shows Worker credential requirements with user-facing labels', async () => {
    const instance = {
      instanceId: '00000000-0000-4000-8000-000000000001',
      definitionId: 'localmcp',
      installedVersion: '1.0.0',
      enabled: true,
      runtimeState: 'stopped',
      healthState: 'unknown',
      role: 'none',
      priority: 0,
      verifiedCapabilities: [],
    }
    mcpWorkersApi.getConnectionStatus.mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', detail: 'Authenticated with MCPWorkers API v1.' })
    mcpWorkersApi.getSnapshot.mockResolvedValue({
      definitions: [{
        id: 'localmcp',
        name: 'LocalMCP',
        definitionVersion: '1.0.0',
        capabilities: [],
        platforms: ['win32-x64'],
        credentialRequirements: [{
          id: 'mcp-server-env',
          label: 'Upstream MCP server credentials',
          description: 'Optional credentials for configured upstream MCP servers.',
          requirement: 'configuration-dependent',
        }],
      }],
      instances: [instance],
    })

    render(<ServicesPage />)

    expect(await screen.findByText(/Credential requirements/)).toBeTruthy()
    expect(screen.getByText('Upstream MCP server credentials')).toBeTruthy()
  })

  it('assigns KeePassXC entries to named LocalMCP upstream targets and saves only references', async () => {
    const instance = {
      instanceId: '00000000-0000-4000-8000-000000000001',
      definitionId: 'localmcp',
      installedVersion: '1.0.0',
      enabled: true,
      runtimeState: 'stopped',
      healthState: 'unknown',
      role: 'none',
      priority: 0,
      verifiedCapabilities: [],
    }
    mcpWorkersApi.getConnectionStatus.mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', detail: 'Authenticated with MCPWorkers API v1.' })
    mcpWorkersApi.listKeePassEntries.mockResolvedValue([{ path: 'Dev Secrets/GitHub Token', title: 'GitHub Token', groupPath: 'Dev Secrets' }])
    mcpWorkersApi.getSnapshot.mockResolvedValue({
      definitions: [{ id: 'localmcp', name: 'LocalMCP', definitionVersion: '1.0.0', capabilities: [], platforms: ['win32-x64'] }],
      instances: [instance],
    })
    mcpWorkersApi.getManagerRuntimeStatus.mockResolvedValue({
      dataRoot: 'C:\\MCPWorkers\\.mcpworkers',
      runtime: { state: 'managed', ownership: 'devkit', pid: 1234, detail: 'Managed by DevKit.' },
    })
    mcpWorkersApi.getInstanceCredentials.mockResolvedValue({
      instanceId: instance.instanceId,
      revision: 4,
      credentials: {},
      targets: [{
        target: 'mcpServers.github.env.GITHUB_TOKEN',
        server: 'github',
        variable: 'GITHUB_TOKEN',
        label: 'GitHub · Token',
        enabled: true,
      }],
    })
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Configure upstream credentials' }))
    expect(await screen.findByText('GitHub · Token')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Browse KeePassXC entries' })[1]!)
    await waitFor(() => expect(mcpWorkersApi.listKeePassEntries).toHaveBeenCalledOnce())
    const assignment = screen.getAllByRole('combobox').at(-1)!
    fireEvent.change(assignment, { target: { value: 'Dev Secrets/GitHub Token' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save assignments' }))
    await waitFor(() => expect(mcpWorkersApi.assignInstanceCredentials).toHaveBeenCalledWith(
      instance.instanceId,
      4,
      { 'mcpServers.github.env.GITHUB_TOKEN': 'Dev Secrets/GitHub Token' },
    ))
  })

  it('builds the one-time credential permission command for the exact Manager data root', async () => {
    const instance = {
      instanceId: '00000000-0000-4000-8000-000000000001',
      definitionId: 'localmcp',
      installedVersion: '1.0.0',
      enabled: true,
      runtimeState: 'stopped',
      healthState: 'unknown',
      role: 'none',
      priority: 0,
      verifiedCapabilities: [],
    }
    mcpWorkersApi.getConnectionStatus.mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', detail: 'Authenticated with MCPWorkers API v1.' })
    mcpWorkersApi.getSnapshot.mockResolvedValue({
      definitions: [{ id: 'localmcp', name: 'LocalMCP', definitionVersion: '1.0.0', capabilities: [], platforms: ['win32-x64'] }],
      instances: [instance],
    })
    mcpWorkersApi.getManagerRuntimeStatus.mockResolvedValue({
      dataRoot: "C:\\MCPWorkers\\Sondr's Store\\.mcpworkers",
      runtime: { state: 'managed', ownership: 'devkit', pid: 1234, detail: 'Managed by DevKit.' },
    })
    mcpWorkersApi.getInstanceCredentials.mockRejectedValue(Object.assign(new Error('Credential scope required.'), { status: 403 }))
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Configure upstream credentials' }))
    await screen.findByText(/MCPWORKERS_DATA_ROOT/)
    fireEvent.click(screen.getByText('Provision the scoped client if it has not been created yet'))
    const command = await screen.findByText((_, element) => element?.tagName === 'CODE' && Boolean(element.textContent?.includes('--id devkit-credentials')))
    expect(command.textContent).toContain("Sondr''s Store")
    expect(command.textContent).toContain('finally')
    expect(command.textContent).toContain('--secret-ref "Dev Secrets / MCPWorkers / DevKit Credential Setup"')
    expect(command.textContent).toContain('--scopes workers.read,workers.credentials')
    fireEvent.click(screen.getByRole('button', { name: 'Copy command' }))
    await waitFor(() => expect(window.api.copyToClipboard).toHaveBeenCalledWith(command.textContent))
    expect(mcpWorkersApi.connect).not.toHaveBeenCalled()
  })

  it('connects the scoped credential client separately without replacing the DevKit client', async () => {
    const instance = {
      instanceId: '00000000-0000-4000-8000-000000000001',
      definitionId: 'localmcp',
      installedVersion: '1.0.0',
      enabled: true,
      runtimeState: 'stopped',
      healthState: 'unknown',
      role: 'none',
      priority: 0,
      verifiedCapabilities: [],
    }
    mcpWorkersApi.getConnectionStatus.mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', detail: 'Authenticated with MCPWorkers API v1.' })
    mcpWorkersApi.getCredentialClientStatus.mockResolvedValue({ state: 'disconnected', baseUrl: 'http://127.0.0.1:43127', detail: 'No dedicated credential client is configured.' })
    mcpWorkersApi.getSnapshot.mockResolvedValue({
      definitions: [{ id: 'localmcp', name: 'LocalMCP', definitionVersion: '1.0.0', capabilities: [], platforms: ['win32-x64'] }],
      instances: [instance],
    })
    mcpWorkersApi.listKeePassEntries.mockResolvedValue([
      { path: 'Dev Secrets/MCPWorkers/DevKit', title: 'DevKit', groupPath: 'Dev Secrets/MCPWorkers' },
      { path: 'Dev Secrets/MCPWorkers/DevKit Credential Setup', title: 'DevKit Credential Setup', groupPath: 'Dev Secrets/MCPWorkers' },
    ])
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Browse KeePassXC entries' }))
    await waitFor(() => expect(mcpWorkersApi.listKeePassEntries).toHaveBeenCalled())
    fireEvent.click(await screen.findByRole('button', { name: 'Configure upstream credentials' }))
    await screen.findByText('Dedicated credential client')
    await screen.findByRole('option', { name: 'Dev Secrets/MCPWorkers / DevKit Credential Setup' })
    const credentialEntrySelect = screen.getByRole('combobox')
    fireEvent.change(credentialEntrySelect, { target: { value: 'Dev Secrets/MCPWorkers/DevKit Credential Setup' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect dedicated credential client' }))

    await waitFor(() => expect(mcpWorkersApi.connectCredentialClient).toHaveBeenCalledWith({
      providerId: 'keepassxc',
      reference: {
        databasePath: 'C:\\KeePass\\vault.kdbx',
        entryPath: 'Dev Secrets/MCPWorkers/DevKit Credential Setup',
        attribute: 'Password',
      },
    }))
    expect(mcpWorkersApi.connect).not.toHaveBeenCalled()
    expect(mcpWorkersApi.getInstanceCredentials).toHaveBeenCalledWith(instance.instanceId)
  })

  it('shows health-check API errors inside the affected Worker card', async () => {
    const instance = {
      instanceId: '00000000-0000-4000-8000-000000000001',
      definitionId: 'localmcp-tunnel',
      installedVersion: '1.0.0',
      enabled: true,
      runtimeState: 'stopped',
      healthState: 'unknown',
      role: 'none',
      priority: 0,
      verifiedCapabilities: [],
      lastError: null,
    }
    mcpWorkersApi.getConnectionStatus.mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', clientId: 'devkit', detail: 'Authenticated with MCPWorkers API v1.' })
    mcpWorkersApi.getSnapshot.mockResolvedValue({ definitions: [{ id: 'localmcp-tunnel', name: 'LocalMCP Tunnel', definitionVersion: '1.0.0', capabilities: [], platforms: ['win32-x64'] }], instances: [instance] })
    mcpWorkersApi.checkHealth.mockRejectedValue(Object.assign(new Error('MCPWorkers API request failed (HTTP 502).'), { status: 502, code: 'HEALTH_CHECK_FAILED' }))
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Check health' }))

    const report = await screen.findByLabelText('Health check details for LocalMCP Tunnel')
    expect(report.textContent).toContain('MCPWorkers API request failed (HTTP 502).')
    expect(report.textContent).toContain('HTTP 502 · HEALTH_CHECK_FAILED')
  })


  it('routes explicit Worker lifecycle actions through MCPWorkers after confirmation', async () => {
    const instance = {
      instanceId: '00000000-0000-4000-8000-000000000001',
      definitionId: 'localmcp',
      installedVersion: '1.0.0',
      enabled: true,
      runtimeState: 'stopped',
      healthState: 'unknown',
      role: 'none',
      priority: 0,
      verifiedCapabilities: [],
      lastError: null,
    }
    mcpWorkersApi.getConnectionStatus.mockResolvedValue({ state: 'connected', baseUrl: 'http://127.0.0.1:43127', clientId: 'devkit', detail: 'Authenticated with MCPWorkers API v1.' })
    mcpWorkersApi.getSnapshot.mockResolvedValue({ definitions: [{ id: 'localmcp', name: 'LocalMCP', definitionVersion: '1.0.0', capabilities: [], platforms: ['win32-x64'] }], instances: [instance] })
    render(<ServicesPage />)
    fireEvent.click(await screen.findByRole('button', { name: /Start/ }))
    await waitFor(() => expect(mcpWorkersApi.lifecycle).toHaveBeenCalledWith(instance.instanceId, 'start'))
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Start LocalMCP?'))
  })

  it('registers a local process service using the form values', async () => {
    render(<ServicesPage />)
    fireEvent.click(screen.getByRole('button', { name: /Register service/ }))
    expect(screen.getByText(/On Windows, Stop forcefully terminates the managed service and its child processes/)).toBeTruthy()
    expect(screen.getByText("Execution details")).toBeTruthy()
    expect(screen.getByText(/shell execution disabled/)).toBeTruthy()

    fireEvent.change(screen.getByPlaceholderText('Local API'), { target: { value: 'Local API' } })
    fireEvent.change(screen.getByPlaceholderText('C:\\Program Files\\...'), { target: { value: 'C:/Tools/node.exe' } })
    fireEvent.change(screen.getByPlaceholderText('C:\\Projects\\service'), { target: { value: 'C:\\Projects\\api' } })
    fireEvent.change(screen.getAllByRole('textbox').find((element) => element.tagName === 'TEXTAREA')!, { target: { value: 'server.js\n--port\n4317' } })
    fireEvent.change(screen.getByPlaceholderText('http://127.0.0.1:4317/health'), { target: { value: 'http://127.0.0.1:4317/health' } })

    fireEvent.click(screen.getAllByRole('button', { name: 'Register service' })[1])

    await waitFor(() => expect(runtimeApi.registerService).toHaveBeenCalledTimes(1))
    const definition = runtimeApi.registerService.mock.calls[0][0]
    expect(definition).toMatchObject({
      id: 'local-api',
      name: 'Local API',
      adapterId: 'process.local',
      owner: { kind: 'managed', resourceId: 'local-api' },
      config: {
        executablePath: 'C:/Tools/node.exe',
        workingDirectory: 'C:\\Projects\\api',
        args: ['server.js', '--port', '4317'],
      },
      readinessProbe: { url: 'http://127.0.0.1:4317/health' },
    })
  })

  it('renders the MCPWorkers Manager only inside its platform group, not as a duplicate Runtime card', async () => {
    runtimeApi.listServices.mockResolvedValue([
      runningItem,
      {
        ...runningItem,
        service: { ...service, id: 'mcpworkers-manager', name: 'MCPWorkers Manager' },
        snapshot: { ...runningItem.snapshot, serviceId: 'mcpworkers-manager' },
      },
    ])
    mcpWorkersApi.getConnectionStatus.mockResolvedValue({
      state: 'connected',
      baseUrl: 'http://127.0.0.1:43127',
      clientId: 'devkit',
      detail: 'Authenticated with MCPWorkers API v1.',
    })
    mcpWorkersApi.getSnapshot.mockResolvedValue({ definitions: [], instances: [] })
    render(<ServicesPage />)

    expect(await screen.findByText('MCPWorkers')).toBeTruthy()
    expect(screen.queryByText('MCPWorkers Manager')).toBeNull()
    expect(screen.getByText('Runtime services').parentElement?.querySelector('strong')?.textContent).toBe('1')
    expect(screen.getByText('Services managed by MCPWorkers')).toBeTruthy()
  })

  it('labels registered services as Runtime-managed', async () => {
    runtimeApi.listServices.mockResolvedValue([runningItem])
    render(<ServicesPage />)
    expect(await screen.findByText('Runtime-managed')).toBeTruthy()
  })

  it('requires review and confirmation before executing a startup plan', async () => {
    runtimeApi.listServices
      .mockResolvedValueOnce([stoppedItem])
      .mockResolvedValueOnce([runningItem])
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: /Start/ }))
    expect(await screen.findByText('Review startup plan')).toBeTruthy()
    expect(screen.getByText('Will start')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Confirm and start/ }))
    await waitFor(() => expect(runtimeApi.executeStartPlan).toHaveBeenCalledWith('local-api', ['local-api']))
    expect(await screen.findByText('Started: local-api.')).toBeTruthy()
  })

  it('stops a running service only after confirmation', async () => {
    runtimeApi.listServices
      .mockResolvedValueOnce([runningItem])
      .mockResolvedValueOnce([stoppedItem])
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: /Stop/ }))
    await waitFor(() => expect(runtimeApi.stopService).toHaveBeenCalledWith('local-api'))
    expect(window.confirm).toHaveBeenCalled()
  })

  it('restarts a running service only after confirmation', async () => {
    runtimeApi.listServices
      .mockResolvedValueOnce([runningItem])
      .mockResolvedValueOnce([runningItem])
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: /Restart/ }))
    await waitFor(() => expect(runtimeApi.restartService).toHaveBeenCalledWith('local-api'))
    expect(window.confirm).toHaveBeenCalled()
  })

  it('does not expose lifecycle actions for an unobservable service', async () => {
    const unknownItem = {
      ...stoppedItem,
      snapshot: {
        ...stoppedItem.snapshot,
        state: 'unknown',
        process: { state: 'unobservable', pid: 4321, observedAt: new Date().toISOString(), identityVerified: false },
      },
    }
    runtimeApi.listServices.mockResolvedValue([unknownItem])
    render(<ServicesPage />)

    expect(await screen.findByText('Unobservable')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Start/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Confirm process stopped/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Remove/ })).toHaveProperty('disabled', true)
  })

  it('clears stale process ownership only after explicit user confirmation', async () => {
    const unknownItem = {
      ...stoppedItem,
      snapshot: {
        ...stoppedItem.snapshot,
        state: 'unknown',
        process: { state: 'unobservable', pid: 4321, observedAt: new Date().toISOString(), identityVerified: false },
      },
    }
    runtimeApi.listServices
      .mockResolvedValueOnce([unknownItem])
      .mockResolvedValueOnce([stoppedItem])
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: /Confirm process stopped/ }))
    await waitFor(() => expect(runtimeApi.acknowledgeUnobservableStopped).toHaveBeenCalledWith('local-api'))
    expect(window.confirm).toHaveBeenCalled()
  })

  it('removes only the service registration after confirmation', async () => {
    runtimeApi.listServices
      .mockResolvedValueOnce([stoppedItem])
      .mockResolvedValueOnce([])
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: /Remove/ }))
    await waitFor(() => expect(runtimeApi.unregisterService).toHaveBeenCalledWith('local-api'))
    expect(window.confirm).toHaveBeenCalled()
  })
  it('shows progress and starts the Manager from the explicit Services action', async () => {
    const managerState = {
      state: 'managed' as const,
      ownership: 'devkit' as const,
      pid: 1234,
      detail: 'MCPWorkers Manager is ready.',
    }
    let completeStart!: (state: typeof managerState) => void
    const startPromise = new Promise<typeof managerState>((resolve) => { completeStart = resolve })
    mcpWorkersApi.startManager.mockReturnValue(startPromise)
    mcpWorkersApi.getManagerRuntimeStatus.mockResolvedValue({ dataRoot: null, runtime: managerState })

    render(<ServicesPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Connect / Launch Manager' }))

    expect(await screen.findByRole('button', { name: /Connecting/ })).toBeTruthy()
    completeStart(managerState)

    await waitFor(() => expect(mcpWorkersApi.startManager).toHaveBeenCalledOnce())
    expect(await screen.findByText(/Runtime ownership: Managed by DevKit/)).toBeTruthy()
  })

})
