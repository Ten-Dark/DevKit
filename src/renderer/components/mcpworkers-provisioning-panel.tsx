import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, Copy, KeyRound, Package, RefreshCw, ShieldCheck } from 'lucide-react'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Card, CardBody, CardTitle } from './ui/card'
import type {
  McpWorkersConnectionStatus,
  McpWorkersPackageProvisioningOperation,
  McpWorkersPackageProvisioningPreview,
  McpWorkersSnapshot,
} from '../../main/integrations/mcpworkers-client.js'
import type { SecretProviderEntry } from '../../main/secrets/secret-provider.js'

interface Props {
  managerDataRoot: string | null
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KiB'
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MiB'
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GiB'
}

export function McpWorkersProvisioningPanel({ managerDataRoot }: Props) {
  const [status, setStatus] = useState<McpWorkersConnectionStatus | null>(null)
  const [databasePath, setDatabasePath] = useState('')
  const [entries, setEntries] = useState<SecretProviderEntry[]>([])
  const [entryPath, setEntryPath] = useState('')
  const [snapshot, setSnapshot] = useState<McpWorkersSnapshot | null>(null)
  const [definitionId, setDefinitionId] = useState('')
  const [releaseTag, setReleaseTag] = useState('')
  const [version, setVersion] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [preview, setPreview] = useState<McpWorkersPackageProvisioningPreview | null>(null)
  const [operation, setOperation] = useState<McpWorkersPackageProvisioningOperation | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const command = useMemo(() => {
    if (!managerDataRoot) return null
    const escapedRoot = managerDataRoot.replace(/'/g, "''")
    return "$previousMcpWorkersDataRoot = $env:MCPWORKERS_DATA_ROOT; try { $env:MCPWORKERS_DATA_ROOT = '" + escapedRoot + "'; npm start -- client create --id devkit-package-provisioning --label \"DevKit package provisioning\" --secret-ref \"Dev Secrets / MCPWorkers / DevKit Package Provisioning\" --scopes workers.read,workers.packages.provision } finally { if ($null -eq $previousMcpWorkersDataRoot) { Remove-Item Env:MCPWORKERS_DATA_ROOT -ErrorAction SilentlyContinue } else { $env:MCPWORKERS_DATA_ROOT = $previousMcpWorkersDataRoot } }"
  }, [managerDataRoot])



  useEffect(() => {
    let cancelled = false
    window.api.mcpWorkers.getProvisioningClientStatus().then((next) => {
      if (cancelled) return
      setStatus(next)
      if (next.state === 'connected') {
        void window.api.mcpWorkers.getProvisioningSnapshot().then((current) => {
          if (cancelled) return
          setSnapshot(current)
          setDefinitionId((value) => value || current.definitions[0]?.id || '')
        }).catch((cause: unknown) => {
          if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not load Worker Definitions.')
        })
      }
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not query the provisioning client.')
    })
    return () => { cancelled = true }
  }, [])

  const selectDatabase = async () => {
    setError(null)
    try {
      const selected = await window.api.mcpWorkers.selectKeePassDatabase()
      if (!selected) return
      setDatabasePath(selected)
      setEntryPath('')
      setEntries(await window.api.mcpWorkers.listKeePassEntries(selected))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read the KeePassXC database.')
    }
  }

  const connect = async () => {
    if (!databasePath || !entryPath) return
    setBusy(true)
    setError(null)
    try {
      const next = await window.api.mcpWorkers.connectProvisioningClient({
        providerId: 'keepassxc',
        reference: { databasePath, entryPath, attribute: 'Password' },
      })
      setStatus(next)
      if (next.state === 'connected') {
        const current = await window.api.mcpWorkers.getProvisioningSnapshot()
        setSnapshot(current)
        setDefinitionId((value) => value || current.definitions[0]?.id || '')
        setNotice('Dedicated package-provisioning client connected.')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not connect the package-provisioning client.')
    } finally {
      setBusy(false)
    }
  }

  const unlock = async () => {
    setBusy(true)
    setError(null)
    try {
      const next = await window.api.mcpWorkers.unlockProvisioningClient()
      setStatus(next)
      if (next.state === 'connected') {
        const current = await window.api.mcpWorkers.getProvisioningSnapshot()
        setSnapshot(current)
        setDefinitionId((value) => value || current.definitions[0]?.id || '')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not unlock the package-provisioning client.')
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setBusy(true)
    setError(null)
    try {
      await window.api.mcpWorkers.disconnectProvisioningClient()
      setStatus({ state: 'disconnected', baseUrl: 'http://127.0.0.1:43127', detail: 'No package-provisioning credential is configured.' })
      setSnapshot(null)
      setPreview(null)
      setOperation(null)
      setNotice('Package-provisioning client disconnected.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not disconnect the package-provisioning client.')
    } finally {
      setBusy(false)
    }
  }

  const prepare = async () => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (preview) await window.api.mcpWorkers.discardPackageProvisioningApproval(preview.id)
      const next = await window.api.mcpWorkers.preparePackageProvisioning({
        definitionId,
        releaseTag,
        version,
        idempotencyKey,
      })
      setPreview(next)
      setOperation(null)
      setIdempotencyKey(crypto.randomUUID())
      setNotice('Immutable package identity resolved. Review the preview before approving installation.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not prepare the package installation.')
    } finally {
      setBusy(false)
    }
  }
  const cancelPreview = async () => {
    if (!preview) return
    setBusy(true)
    setError(null)
    try {
      await window.api.mcpWorkers.discardPackageProvisioningApproval(preview.id)
      setPreview(null)
      setNotice('Package preview cancelled. One-time approval material discarded.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not discard the package approval preview.')
    } finally {
      setBusy(false)
    }
  }


  const approve = async () => {
    if (!preview) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await window.api.mcpWorkers.approvePackageProvisioning(preview.id)
      if (!result.approved || !result.operation) {
        setNotice('Installation was cancelled. No package changes were made.')
        return
      }
      setOperation(result.operation)
      setPreview(null)
      setNotice(result.operation.state === 'installed'
        ? 'Immutable package installed. No Worker Instance was registered or started.'
        : 'Installation request completed with state: ' + result.operation.state + '.')
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : 'Package installation could not be completed.'
      setPreview(null)
      try {
        const current = await window.api.mcpWorkers.getPackageProvisioningOperation(preview.id)
        setOperation(current)
        setError(detail + ' Latest Manager operation state: ' + current.state + '. Refresh status before taking further action.')
      } catch {
        setError(detail + ' Commit outcome could not be confirmed. Approval material cannot be reused. Operation ID: ' + preview.id + '. Refresh its status before retrying.')
      }
    } finally {
      setBusy(false)
    }
  }

  const refreshOperation = async () => {
    if (!operation) return
    setBusy(true)
    setError(null)
    try {
      const next = await window.api.mcpWorkers.getPackageProvisioningOperation(operation.id)
      setOperation(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not refresh package operation status.')
    } finally {
      setBusy(false)
    }
  }

  const copyCommand = async () => {
    if (!command) return
    const result = await window.api.copyToClipboard(command)
    setNotice(result.success ? 'Scoped-client creation command copied.' : 'Could not copy the command.')
  }

  return (
    <Card>
      <CardTitle icon={<Package size={16} />}>Worker package provisioning</CardTitle>
      <CardBody>
        Installs a verified immutable Worker package only. This workflow does not register, configure, activate, start or stop Worker Instances.
      </CardBody>

      <div className="service-provisioning-panel">

          <div>
            <strong>Dedicated provisioning client</strong>
            <small>Separate KeePassXC entry and least-privilege token. Manager root credentials are never used.</small>
          </div>
          <span className={'service-state service-state-' + (status?.state === 'connected' ? 'running' : status?.state === 'configured' ? 'degraded' : 'unknown')}>
            {status?.state ?? 'Checking'}
          </span>

        {status?.state !== 'connected' ? (
          <div className="service-provisioning-connect">
            <p className="service-form-hint">Create a dedicated external client with <code>workers.read,workers.packages.provision</code>. Save its generated token in KeePassXC at <code>Dev Secrets / MCPWorkers / DevKit Package Provisioning</code>.</p>
            {command ? (
              <div className="service-provisioning-command">
                <code>{command}</code>
                <Button variant="secondary" onClick={() => void copyCommand()}><Copy size={13} /> Copy CLI command</Button>
              </div>
            ) : (
              <p className="service-form-hint">Configure the MCPWorkers data directory before creating the scoped client.</p>
            )}
            <div className="service-form-actions">
              <Button variant="secondary" onClick={() => void selectDatabase()} disabled={busy}>Select KeePassXC database</Button>
              {entries.length > 0 && (
                <select className="input" value={entryPath} onChange={(event) => setEntryPath(event.target.value)}>
                  <option value="">Select provisioning token entry</option>
                  {entries.map((entry) => <option key={entry.path} value={entry.path}>{entry.groupPath ? entry.groupPath + ' / ' + entry.title : entry.title}</option>)}
                </select>
              )}
              {status?.state === 'configured'
                ? <Button onClick={() => void unlock()} disabled={busy}><KeyRound size={13} /> Unlock client</Button>
                : <Button onClick={() => void connect()} disabled={busy || !databasePath || !entryPath}>Connect scoped client</Button>}

            </div>
          </div>
        ) : (
          <>
            <div className="service-provisioning-connected">
              <span><ShieldCheck size={14} /> Connected to {status.baseUrl}</span>
              <Button variant="ghost" onClick={() => void disconnect()} disabled={busy}>Disconnect</Button>
            </div>

            <div className="service-form-grid">
              <label className="service-form-field">
                <span className="service-form-label">Worker Definition</span>
                <select className="input" value={definitionId} onChange={(event) => setDefinitionId(event.target.value)}>
                  <option value="">Select a supported Definition</option>
                  {(snapshot?.definitions ?? []).map((definition) => (
                    <option key={definition.id} value={definition.id}>{definition.name} ({definition.id})</option>
                  ))}
                </select>

              </label>
              <label className="service-form-field">
                <span className="service-form-label">Exact release tag</span>
                <Input value={releaseTag} onChange={(event) => setReleaseTag(event.target.value)} placeholder="v1.2.3" />
                <span className="service-form-hint">Floating tags such as latest are rejected.</span>
              </label>
              <label className="service-form-field">
                <span className="service-form-label">Expected semantic version</span>
                <Input value={version} onChange={(event) => setVersion(event.target.value)} placeholder="1.2.3" />
              </label>
            </div>
            <div className="service-form-actions">
              <Button onClick={() => void prepare()} disabled={busy || !definitionId || !releaseTag.trim() || !version.trim()}>
                {busy ? 'Preparing…' : 'Prepare package'}
              </Button>
            </div>

            {preview && (
              <div className="service-provisioning-preview">
                <div className="service-provisioning-header">
                  <strong>Review immutable package identity</strong>
                  <span className="service-state service-state-degraded">Awaiting approval</span>
                </div>
                <div className="service-details-grid">
                  <div><span>Definition</span><strong>{preview.definitionId}</strong></div>
                  <div><span>Version</span><strong>{preview.version}</strong></div>
                  <div><span>Source repository</span><strong>{preview.sourceRepository}</strong></div>
                  <div><span>Release tag</span><strong>{preview.releaseTag}</strong></div>
                  <div><span>Target</span><strong>{preview.target.os}-{preview.target.arch}</strong></div>
                  <div><span>Approval expires</span><strong>{new Date(preview.expiresAt).toLocaleString()}</strong></div>
                  <div className="service-details-wide"><span>Manifest SHA-256</span><code>{preview.manifestSha256}</code></div>
                  <div className="service-details-wide"><span>Archive SHA-256</span><code>{preview.archiveSha256}</code></div>
                  <div className="service-details-wide"><span>Capabilities</span><strong>{preview.capabilities.join(', ') || 'None'}</strong></div>
                  <div className="service-details-wide"><span>Permissions</span><strong>{preview.permissions.join(', ') || 'None'}</strong></div>
                </div>
                <div className="service-form-actions">
                  <Button variant="secondary" onClick={() => void cancelPreview()} disabled={busy}>Cancel preview</Button>
                  <Button onClick={() => void approve()} disabled={busy}>Approve & install</Button>
                </div>
                <small>Approval opens a native Main Process confirmation. The one-time challenge is never exposed to the Renderer.</small>
              </div>
            )}

            {operation && (
              <div className="service-provisioning-operation">
                <div className="service-provisioning-header">
                  <strong>{operation.definitionId}@{operation.version}</strong>
                  <span className={'service-state service-state-' + (operation.state === 'installed' ? 'running' : operation.state === 'failed' ? 'failed' : 'degraded')}>{operation.state}</span>
                </div>
                {operation.result && (
                  <div className="service-details-grid">
                    <div><span>Package reference</span><strong>{operation.result.packageRef}</strong></div>
                    <div><span>Files</span><strong>{operation.result.fileCount}</strong></div>
                    <div><span>Installed size</span><strong>{formatBytes(operation.result.totalBytes)}</strong></div>
                    <div><span>Commit</span><code>{operation.result.commitSha}</code></div>
                  </div>
                )}
                {operation.state === 'installing' && <p className="service-form-hint">Installation is still running. Refresh status to observe the operation; do not retry the commit.</p>}
                {operation.state === 'reconciliation-required' && <p className="service-plan-warning">The operation outcome is uncertain. Do not retry or clean package files manually; reconcile the Manager operation first.</p>}
                <div className="service-form-actions">
                  <Button variant="secondary" onClick={() => void refreshOperation()} disabled={busy}><RefreshCw size={13} /> Refresh operation</Button>
                </div>
              </div>
            )}
          </>
        )}

        {error && <p className="service-plan-blocker" role="alert"><AlertCircle size={14} /> {error}</p>}
        {notice && <p className="service-form-hint" role="status"><CheckCircle2 size={14} /> {notice}</p>}
      </div>
    </Card>
  )
}
