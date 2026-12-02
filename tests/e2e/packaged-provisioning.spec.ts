import { _electron as electron } from 'playwright/test'
import { test, expect } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs/promises'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const PACKAGED_EXE = path.resolve(
  process.env.PACKAGED_EXE ?? path.join(__dirname, '..', '..', 'dist', 'win-unpacked', 'Dev Toolbox.exe'),
)

async function waitForFileSize(filePath: string, minimumSize: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const size = await fs.stat(filePath).then((stat) => stat.size).catch(() => 0)
    if (size >= minimumSize) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('Provisioning fixture did not publish metadata within ' + timeoutMs + ' ms.')
}

async function stopFixtureProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exit = once(child, 'exit')
  child.kill('SIGTERM')
  await Promise.race([exit, new Promise((resolve) => setTimeout(resolve, 10_000))])
  if (child.exitCode === null && child.signalCode === null) child.kill()
}

test.describe('Packaged package provisioning acceptance', () => {
  test('uses the packaged Main-process approval flow, isolated Secret Provider and real Manager PackageInstaller', async () => {
    test.setTimeout(150_000)
    if (!process.env.MCPWORKERS_REPO) {
      throw new Error('MCPWORKERS_REPO must point to the compatible isolated MCPWorkers feature worktree.')
    }
    if (!(await fs.stat(PACKAGED_EXE).catch(() => false))) {
      throw new Error('Packaged executable not found at ' + PACKAGED_EXE + '. Build the Windows distribution first.')
    }

    const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'packaged-provisioning-acceptance-'))
    const metadataPath = path.join(userDataDir, 'manager-fixture.json')
    const fixtureScript = path.join(__dirname, '..', '..', 'scripts', 'serve-mcpworkers-provisioning-e2e-fixture.mjs')
    const fixtureProcess = spawn(process.execPath, [fixtureScript, metadataPath], {
      env: { ...process.env },
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let fixtureStderr = ''
    fixtureProcess.stderr?.on('data', (chunk: Buffer) => { fixtureStderr += chunk.toString('utf8') })
    let electronApp: Awaited<ReturnType<typeof electron.launch>> | undefined

    try {
      try {
        await waitForFileSize(metadataPath, 32, 30_000)
      } catch (error) {
        throw new Error((error instanceof Error ? error.message : String(error)) + '\nFixture stderr:\n' + fixtureStderr, { cause: error })
      }
      const fixture = JSON.parse(await fs.readFile(metadataPath, 'utf8')) as {
        baseUrl: string
        controlUrl: string
        root: string
        clientToken: string
        definitionId: string
        releaseTag: string
        version: string
        target: { os: string; arch: string }
        manifestSha256: string
        archiveSha256: string
        commitSha: string
        entryContent: string
        expectedFileCount: number
        expectedTotalBytes: number
      }

      electronApp = await electron.launch({
        executablePath: PACKAGED_EXE,
        args: ['--user-data-dir=' + userDataDir],
        env: {
          ...process.env,
          DEVKIT_USER_DATA_DIR: userDataDir,
          NODE_ENV: 'production',
        },
      })

      const window = await electronApp.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await electronApp.evaluate(async ({ app, ipcMain, dialog }, fixtureData) => {
        const moduleApi = process.getBuiltinModule('node:module') as typeof import('node:module')
        const nodePath = process.getBuiltinModule('node:path') as typeof import('node:path')
        const requireFromApp = moduleApi.createRequire(nodePath.join(app.getAppPath(), 'dist-electron/main/main.js'))
        const { McpWorkersClient } = requireFromApp('./integrations/mcpworkers-client.js')
        const { registerMcpWorkersHandlers } = requireFromApp('./integrations/integration-ipc.js')
        const { getRegisteredChannels, resetIpcRegistry } = requireFromApp('./ipc-registry.js')

        const calls = {
          prepared: 0,
          approved: 0,
          confirmation: 0,
          operationId: null as string | null,
          dialogDetail: '',
        }
        const state = globalThis as typeof globalThis & { __packagedProvisioningAcceptance?: typeof calls }
        state.__packagedProvisioningAcceptance = calls

        const secretProviders = {
          resolve: async () => fixtureData.clientToken,
          clearSession: () => undefined,
        }
        const secretStore = {
          encrypt: (value: string) => 'e2e-encrypted:' + Buffer.from(value).toString('base64'),
          decrypt: (value: string) => Buffer.from(value.slice('e2e-encrypted:'.length), 'base64').toString('utf8'),
        }
        const createClient = (name: string) => new McpWorkersClient({
          baseUrl: fixtureData.baseUrl,
          timeoutMs: 5_000,
          secretProviders,
          storePath: nodePath.join(app.getPath('userData'), 'mcpworkers-' + name + '-e2e.json'),
          secretStore,
        })
        const client = createClient('default')
        const credentialClient = createClient('credential')
        const provisioningClient = createClient('provisioning')
        const reference = {
          providerId: 'keepassxc',
          reference: {
            databasePath: nodePath.join(app.getPath('userData'), 'fixture-only.kdbx'),
            entryPath: 'Dev Secrets / MCPWorkers / DevKit Package Provisioning',
            attribute: 'Password',
          },
        }
        const connection = await provisioningClient.connect(reference)
        if (connection.state !== 'connected') {
          throw new Error('Test Secret Provider could not authenticate the packaged provisioning client: ' + connection.detail)
        }

        const prepare = provisioningClient.preparePackageProvisioning.bind(provisioningClient)
        provisioningClient.preparePackageProvisioning = async (input: unknown) => {
          calls.prepared += 1
          const preview = await prepare(input)
          calls.operationId = preview.id
          return preview
        }
        const commit = provisioningClient.commitPreparedPackageProvisioning.bind(provisioningClient)
        provisioningClient.commitPreparedPackageProvisioning = async (operationId: string) => {
          calls.approved += 1
          return commit(operationId)
        }

        const managerState = {
          state: 'external',
          ownership: 'external',
          detail: 'Disposable packaged E2E Manager fixture.',
        }
        const managerRuntime = {
          refreshState: async () => managerState,
          getState: () => managerState,
          startOrAttach: async () => managerState,
          shutdown: async () => managerState,
        }
        const managerConfig = {
          getDataRoot: () => fixtureData.root,
          setDataRoot: async () => fixtureData.root,
        }

        const registeredMcpChannels = getRegisteredChannels().filter((channel: string) => channel.startsWith('mcpworkers:'))
        for (const channel of registeredMcpChannels) ipcMain.removeHandler(channel)
        resetIpcRegistry()
        registerMcpWorkersHandlers(client, {
          credentialClient,
          provisioningClient,
          promptForPassword: async () => 'test-only-unlock-value',
          managerRuntime,
          managerConfig,
        })

        Object.defineProperty(dialog, 'showMessageBox', {
          configurable: true,
          value: async (...args: unknown[]) => {
            calls.confirmation += 1
            const options = args[args.length - 1] as { detail?: string } | undefined
            calls.dialogDetail = options?.detail ?? ''
            return { response: 0, checkboxChecked: false }
          },
        })
      }, fixture)

      await window.getByRole('button', { name: 'Services', exact: true }).click()
      await expect(window.getByRole('heading', { name: 'Services', exact: true })).toBeVisible()
      await expect(window.getByText('Dedicated provisioning client')).toBeVisible()
      await expect(window.getByText('connected', { exact: true })).toBeVisible()
      await window.getByLabel('Worker Definition').selectOption(fixture.definitionId)
      await window.getByPlaceholder('v1.2.3').fill(fixture.releaseTag)
      await window.getByRole('textbox', { name: 'Expected semantic version' }).fill(fixture.version)
      await window.getByRole('button', { name: 'Prepare package' }).click()
      await expect(window.getByText('Review immutable package identity')).toBeVisible()
      await expect(window.getByText(fixture.manifestSha256)).toBeVisible()
      await expect(window.getByText(fixture.archiveSha256)).toBeVisible()
      await window.getByRole('button', { name: 'Approve & install' }).click()
      await expect(window.getByText('Immutable package installed. No Worker Instance was registered or started.')).toBeVisible()
      await expect(window.getByText('installed', { exact: true })).toBeVisible()

      const calls = await electronApp.evaluate(() => (globalThis as typeof globalThis & {
        __packagedProvisioningAcceptance: {
          prepared: number
          approved: number
          confirmation: number
          operationId: string | null
          dialogDetail: string
        }
      }).__packagedProvisioningAcceptance)
      expect(calls).toMatchObject({ prepared: 1, approved: 1, confirmation: 1 })
      expect(calls.operationId).toBeTruthy()
      expect(calls.dialogDetail).toContain('Manifest SHA-256: ' + fixture.manifestSha256)
      expect(calls.dialogDetail).toContain('Archive SHA-256: ' + fixture.archiveSha256)
      expect(calls.dialogDetail).not.toContain('challenge')

      const storedReference = await fs.readFile(path.join(userDataDir, 'mcpworkers-provisioning-e2e.json'), 'utf8')
      expect(storedReference).not.toContain(fixture.clientToken)

      const packageEntry = path.join(fixture.root, 'packages', fixture.definitionId, fixture.version, 'dist', 'index.js')
      expect(await fs.readFile(packageEntry, 'utf8')).toBe(fixture.entryContent)

      const operationId = calls.operationId as string
      const authHeaders = { Authorization: 'Bearer ' + fixture.clientToken }
      const statusResponse = await fetch(fixture.baseUrl + '/v1/package-provisioning/operations/' + operationId, { headers: authHeaders })
      expect(statusResponse.status).toBe(200)
      const statusPayload = await statusResponse.json() as { operation: { state: string; result?: { fileCount: number; totalBytes: number; commitSha: string } } }
      expect(statusPayload.operation.state).toBe('installed')
      expect(statusPayload.operation.result).toMatchObject({
        fileCount: fixture.expectedFileCount,
        totalBytes: fixture.expectedTotalBytes,
        commitSha: fixture.commitSha,
      })
      const instancesResponse = await fetch(fixture.baseUrl + '/v1/instances', { headers: authHeaders })
      expect(instancesResponse.status).toBe(200)
      expect((await instancesResponse.json() as { instances: unknown[] }).instances).toEqual([])

      const restartResponse = await fetch(fixture.controlUrl + '/restart', { method: 'POST' })
      expect(restartResponse.status).toBe(200)
      const restarted = await restartResponse.json() as { baseUrl: string }
      const afterRestartResponse = await fetch(restarted.baseUrl + '/v1/package-provisioning/operations/' + operationId, { headers: authHeaders })
      expect(afterRestartResponse.status).toBe(200)
      const afterRestart = await afterRestartResponse.json() as { operation: { state: string } }
      expect(afterRestart.operation.state).toBe('installed')
      const instancesAfterRestart = await fetch(restarted.baseUrl + '/v1/instances', { headers: authHeaders })
      expect((await instancesAfterRestart.json() as { instances: unknown[] }).instances).toEqual([])
    } finally {
      if (electronApp) await electronApp.close().catch(() => {})
      await stopFixtureProcess(fixtureProcess)
      await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {})
    }
  })
})
