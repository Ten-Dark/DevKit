import { spawn, type ChildProcess } from 'node:child_process'
import type { Duplex } from 'node:stream'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { ensureSafeDirectory, resolveWorkspacePaths } from '../workspace.js'
import type { LocalIntegrationStatus } from './local-integrations.js'
import { AggregatorControlPipe } from './aggregator-control-pipe.js'

const MAX_SETTINGS_BYTES = 16 * 1024
const STATUS_TIMEOUT_MS = 10_000
const CONTROL_READY_TIMEOUT_MS = 10_000
const STOP_HINT = 'Close Multi-AI Aggregator from its own window. DevKit does not force-terminate this external application.'

function quotePowerShell(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'"
}

function powershellPath(): string {
  const systemRoot = process.env.SystemRoot || 'C:\\Windows'
  return path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

function runPowerShell(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(powershellPath(), [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script,
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], shell: false })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(stdout)
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(new Error('Multi-AI Aggregator status probe timed out.'))
    }, STATUS_TIMEOUT_MS)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => { stdout = (stdout + chunk).slice(-16_000) })
    child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-4_000) })
    child.once('error', error => finish(error))
    child.once('close', code => {
      if (code !== 0) finish(new Error(stderr.trim() || 'Could not inspect Multi-AI Aggregator process state.'))
      else finish()
    })
  })
}

interface StoredExecutable {
  schemaVersion: 1
  executablePath: string
}

export class MultiAggregatorManager {
  private readonly settingsPath: string
  private executablePath: string | null = null
  private initialized?: Promise<void>
  private operationQueue: Promise<void> = Promise.resolve()
  private aggregatorChild: ChildProcess | null = null
  private controlPipe: AggregatorControlPipe | null = null

  constructor(settingsPath = path.join(resolveWorkspacePaths().services, 'multiaggregator.json')) {
    this.settingsPath = settingsPath
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operationQueue.then(operation)
    this.operationQueue = result.then(() => undefined, () => undefined)
    return result
  }

  async initialize(): Promise<void> {
    if (!this.initialized) this.initialized = this.load()
    return this.initialized
  }

  private async load(): Promise<void> {
    await ensureSafeDirectory(path.dirname(this.settingsPath))
    try {
      const stat = await fs.lstat(this.settingsPath)
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Multi-AI Aggregator settings must be a regular file.')
      if (stat.size > MAX_SETTINGS_BYTES) throw new Error('Multi-AI Aggregator settings exceed 16 KiB.')
      const parsed: unknown = JSON.parse(await fs.readFile(this.settingsPath, 'utf8'))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Multi-AI Aggregator settings are invalid.')
      const record = parsed as Record<string, unknown>
      if (record.schemaVersion !== 1 || typeof record.executablePath !== 'string' || !path.isAbsolute(record.executablePath)) {
        throw new Error('Multi-AI Aggregator settings use an unsupported schema.')
      }
      this.executablePath = path.resolve(record.executablePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  private async persist(): Promise<void> {
    await ensureSafeDirectory(path.dirname(this.settingsPath))
    try {
      const stat = await fs.lstat(this.settingsPath)
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Multi-AI Aggregator settings destination must be a regular file.')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    const tempPath = this.settingsPath + '.' + process.pid + '.' + randomUUID() + '.tmp'
    const document: StoredExecutable = { schemaVersion: 1, executablePath: this.executablePath! }
    try {
      await fs.writeFile(tempPath, JSON.stringify(document, null, 2), { encoding: 'utf8', flag: 'wx' })
      await fs.rename(tempPath, this.settingsPath)
    } catch (error) {
      await fs.unlink(tempPath).catch(() => undefined)
      throw error
    }
  }

  async setExecutable(executable: unknown): Promise<string> {
    return this.enqueue(async () => {
      await this.initialize()
      if (typeof executable !== 'string' || executable.length > 4_096 || !path.isAbsolute(executable)) {
        throw new Error('Multi-AI Aggregator executable must be an absolute path.')
      }
      const stat = await fs.lstat(executable)
      if (stat.isSymbolicLink() || !stat.isFile() || path.basename(executable).toLocaleLowerCase() !== 'multi-ai aggregator.exe') {
        throw new Error('Select the Multi-AI Aggregator executable file.')
      }
      const realPath = await fs.realpath(executable)
      const previous = this.executablePath
      this.executablePath = realPath
      try {
        await this.persist()
      } catch (error) {
        this.executablePath = previous
        throw error
      }
      return realPath
    })
  }

  async clearExecutable(): Promise<boolean> {
    return this.enqueue(async () => {
      await this.initialize()
      if (!this.executablePath) return false
      if (this.aggregatorChild && !this.aggregatorChild.killed) {
        throw new Error('Disconnect and close Multi-AI Aggregator before clearing its executable.')
      }
      const previous = this.executablePath
      this.executablePath = null
      try {
        await fs.unlink(this.settingsPath).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error
        })
      } catch (error) {
        this.executablePath = previous
        throw error
      }
      return true
    })
  }

  async getStatus(): Promise<LocalIntegrationStatus> {
    await this.initialize()
    if (!this.executablePath) {
      return {
        id: 'multiaggregator', name: 'Multi-AI Aggregator', state: 'unavailable',
        description: 'Desktop AI workspace and local browser bridge.',
        detail: 'Select the installed Multi-AI Aggregator executable to enable launch from DevKit.',
        canStart: false, canStop: false, stopHint: STOP_HINT,
      }
    }
    try {
      const stat = await fs.lstat(this.executablePath)
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Configured executable is no longer a regular file.')
      const realPath = await fs.realpath(this.executablePath)
      if (realPath.toLocaleLowerCase() !== this.executablePath.toLocaleLowerCase()) {
        throw new Error('Configured executable resolves through a symbolic link.')
      }
      const script = [
        '$exe = ' + quotePowerShell(realPath),
        '$process = Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -ieq $exe } | Select-Object -First 1',
        '$pidValue = if ($process) { [int]$process.ProcessId } else { $null }',
        '[pscustomobject]@{ running = [bool]($null -ne $process); pid = $pidValue } | ConvertTo-Json -Compress',
      ].join('\\n')
      const output = await runPowerShell(script)
      const firstBrace = output.indexOf('{')
      const lastBrace = output.lastIndexOf('}')
      if (firstBrace < 0 || lastBrace <= firstBrace) throw new Error('Multi-AI Aggregator returned an invalid process status.')
      const payload: unknown = JSON.parse(output.slice(firstBrace, lastBrace + 1))
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Multi-AI Aggregator process status is invalid.')
      const record = payload as Record<string, unknown>
      const running = record.running === true
      const pid = typeof record.pid === 'number' && Number.isInteger(record.pid) ? record.pid : undefined
      return {
        id: 'multiaggregator', name: 'Multi-AI Aggregator', state: running ? 'running' : 'stopped',
        description: 'Desktop AI workspace and local browser bridge.',
        detail: running ? 'Application is running. Close it from its own window.' : 'Installed application is ready to launch.',
        ...(pid ? { pid } : {}), canStart: !running, canStop: false, stopHint: STOP_HINT,
      }
    } catch (error) {
      return {
        id: 'multiaggregator', name: 'Multi-AI Aggregator', state: 'error',
        description: 'Desktop AI workspace and local browser bridge.',
        detail: error instanceof Error ? error.message : 'Could not inspect Multi-AI Aggregator.',
        canStart: false, canStop: false, stopHint: STOP_HINT,
      }
    }
  }


  async start(): Promise<LocalIntegrationStatus> {
    await this.initialize()
    if (!this.executablePath) throw new Error('Select the Multi-AI Aggregator executable before launching it.')
    if (this.aggregatorChild && this.controlPipe?.isReady) {
      return {
        id: 'multiaggregator', name: 'Multi-AI Aggregator', state: 'running',
        description: 'Desktop AI workspace and local browser bridge.',
        detail: 'Application launched by DevKit with its secure control channel.',
        canStart: false, canStop: false, stopHint: STOP_HINT,
      }
    }
    const status = await this.getStatus()
    if (status.state === 'running') {
      throw new Error('Multi-AI Aggregator is already running outside DevKit. Close it and relaunch from DevKit to enable the secure Worker control channel.')
    }
    if (status.state === 'error' || status.state === 'unavailable') throw new Error(status.detail || 'Multi-AI Aggregator is unavailable.')

    const inheritedEnvironment = [
      'SystemRoot', 'WINDIR', 'PATH', 'TEMP', 'TMP',
      'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
    ]
    const childEnvironment = Object.fromEntries(
      inheritedEnvironment.flatMap(key => process.env[key] === undefined ? [] : [[key, process.env[key]!]]),
    )
    const child = spawn(this.executablePath, [], {
      cwd: path.dirname(this.executablePath),
      detached: false,
      windowsHide: false,
      stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
      shell: false,
      env: { ...childEnvironment, DEVKIT_CONTROL_FD: '3' },
    })
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject)
      child.once('spawn', resolve)
    })
    const controlStream = child.stdio[3]
    if (!controlStream || typeof controlStream === 'string') {
      child.kill()
      throw new Error('Could not establish the Aggregator secure control pipe.')
    }

    const pipe = new AggregatorControlPipe(controlStream as Duplex)
    pipe.start()
    this.aggregatorChild = child
    this.controlPipe = pipe
    child.once('exit', () => {
      pipe.close()
      if (this.aggregatorChild === child) {
        this.aggregatorChild = null
        this.controlPipe = null
      }
    })
    child.unref()
    ;(controlStream as Duplex & { unref?: () => void }).unref?.()

    try {
      await pipe.waitUntilReady(CONTROL_READY_TIMEOUT_MS)
    } catch (error) {
      pipe.close()
      child.kill()
      this.aggregatorChild = null
      this.controlPipe = null
      throw error
    }
    return {
      id: 'multiaggregator', name: 'Multi-AI Aggregator', state: 'running',
      description: 'Desktop AI workspace and local browser bridge.',
      detail: 'Application launched by DevKit with its secure control channel.',
      canStart: false, canStop: false, stopHint: STOP_HINT,
    }
  }

  async connectToolRouter(profileId: string, endpoint: string, callerToken: string): Promise<{
    profileId: string; connected: true; toolCount: number; toolNames: string[]
  }> {
    if (!this.controlPipe?.isReady) throw new Error('Launch Multi-AI Aggregator from DevKit before connecting a Worker.')
    return await this.controlPipe.request('tool-router.connect', {
      profileId, endpoint, callerToken,
    })
  }
  async disconnectToolRouter(profileId: string): Promise<{ profileId: string; disconnected: true }> {
    if (!this.controlPipe?.isReady) throw new Error('Aggregator secure control channel is not available.')
    return await this.controlPipe.request('tool-router.disconnect', { profileId })
  }

  async getToolRouterStatus(): Promise<{ profileIds: string[] }> {
    if (!this.controlPipe?.isReady) return { profileIds: [] }
    return await this.controlPipe.request('tool-router.get-status')
  }

  async stop(): Promise<LocalIntegrationStatus> {
    return this.getStatus()
  }
}
