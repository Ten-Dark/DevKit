import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createInterface, type Interface as ReadLineInterface } from 'node:readline';
import path from 'node:path';

const PIPE_PREFIX = '\\\\.\\pipe\\';
const PIPE_NAMESPACE = 'devkit-mcpworkers-secrets-';
const MAX_MESSAGE_BYTES = 16 * 1024;
const MAX_SECRET_BYTES = 8 * 1024;
const HELPER_READY_TIMEOUT_MS = 10_000;

export interface RuntimeCredentialRequest {
  workerId: string;
  credentialId: string;
  reference: string;
}

export interface RuntimeCredentialBrokerServer {
  readonly path: string;
  readonly capability: string;
  setManagerPid(pid: number): Promise<void>;
  close(): Promise<void>;
}

export interface RuntimeCredentialBrokerOptions {
  helperPath: string;
  resolveCredential(request: RuntimeCredentialRequest): Promise<string>;
  verifyManagerProcess(pid: number): Promise<boolean>;
  pipePath?: string;
  capability?: string;
  spawnImpl?: typeof nodeSpawn;
}

function isSafeReference(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
    && value.length <= 512 && !/[\r\n\0]/u.test(value);
}



export async function createRuntimeCredentialBroker(
  options: RuntimeCredentialBrokerOptions,
): Promise<RuntimeCredentialBrokerServer> {
  if (process.platform !== 'win32') {
    throw new Error('MCPWorkers credential broker requires Windows named-pipe support.');
  }
  if (!path.isAbsolute(options.helperPath) || options.helperPath.length > 4_096) {
    throw new Error('MCPWorkers credential broker helper path is invalid.');
  }

  const pipePath = options.pipePath
    ?? PIPE_PREFIX + PIPE_NAMESPACE + randomUUID();
  if (!pipePath.startsWith(PIPE_PREFIX + PIPE_NAMESPACE) || pipePath.length > 240) {
    throw new Error('MCPWorkers credential broker pipe path is outside the DevKit session namespace.');
  }
  const pipeName = pipePath.slice(PIPE_PREFIX.length);
  const capability = options.capability ?? randomBytes(32).toString('hex');
  if (!/^[a-f0-9]{64}$/iu.test(capability)) throw new Error('MCPWorkers credential broker capability is invalid.');

  const spawnImpl = options.spawnImpl ?? nodeSpawn;
  let child: ChildProcess | undefined;
  let lines: ReadLineInterface | undefined;
  let managerPid: number | null = null;
  let closed = false;
  let ready = false;
  let readyReject: ((error: Error) => void) | undefined;

  const writeResponse = (payload: Record<string, unknown>) => {
    if (!child?.stdin || child.stdin.destroyed) return;
    const serialized = JSON.stringify(payload) + '\n';
    if (Buffer.byteLength(serialized, 'utf8') <= MAX_MESSAGE_BYTES) child.stdin.write(serialized);
  };

  const startHelper = async (pid: number): Promise<void> => {
    if (child) throw new Error('MCPWorkers credential broker helper is already running.');
    managerPid = pid;
    child = spawnImpl(options.helperPath, [pipeName, String(pid)], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    if (!child.stdout || !child.stdin) throw new Error('MCPWorkers credential broker helper could not open its control channel.');
    child.stdin.write(JSON.stringify({ type: 'init', capability }) + '\n');

    lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    let readyResolve!: () => void;
    const readyPromise = new Promise<void>((resolve, reject) => {
      readyResolve = resolve;
      readyReject = reject;
    });

    lines.on('line', (line) => {
      if (!ready) {
        if (line === 'READY') {
          ready = true;
          readyResolve();
          readyReject = undefined;
          return;
        }
        readyReject?.(new Error('MCPWorkers credential broker helper failed to initialize.'));
        return;
      }
      void (async () => {
        let requestId: string | undefined;
        try {
          if (Buffer.byteLength(line, 'utf8') > MAX_MESSAGE_BYTES) throw new Error('Request is too large.');
          const parsed: unknown = JSON.parse(line);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid request.');
          const request = parsed as Record<string, unknown>;
          requestId = typeof request.requestId === 'string' ? request.requestId : undefined;
          if (request.type !== 'request' || typeof requestId !== 'string'
            || !/^[0-9a-f-]{36}$/iu.test(requestId)
            || !Number.isSafeInteger(request.clientPid) || Number(request.clientPid) <= 0
            || managerPid === null || request.clientPid !== managerPid
            || request.workerId !== 'localmcp'
            || typeof request.credentialId !== 'string' || !/^mcp-server-env-[a-f0-9]{32}$/iu.test(request.credentialId)
            || !isSafeReference(request.reference)) {
            throw new Error('The Manager process is not authorized to request this credential.');
          }
          if (!await options.verifyManagerProcess(managerPid)) {
            throw new Error('The Manager process identity could not be verified.');
          }
          const secret = await options.resolveCredential({
            workerId: request.workerId,
            credentialId: request.credentialId,
            reference: request.reference,
          });
          if (typeof secret !== 'string' || !secret
            || Buffer.byteLength(secret, 'utf8') > MAX_SECRET_BYTES
            || /\0/u.test(secret)) {
            throw new Error('KeePassXC returned an invalid secret value.');
          }
          writeResponse({ requestId, ok: true, secret });
        } catch (error) {
          writeResponse({
            requestId: requestId ?? null,
            ok: false,
            error: error instanceof Error ? error.message.slice(0, 512) : 'Credential resolution failed.',
          });
        }
      })();
    });

    child.once('error', () => readyReject?.(new Error('MCPWorkers credential broker helper could not be started.')));
    child.once('exit', (code) => {
      if (!ready) readyReject?.(new Error('MCPWorkers credential broker helper exited before becoming ready.'));
      if (code !== 0 && !closed) {
        readyReject?.(new Error('MCPWorkers credential broker helper stopped unexpectedly.'));
      }
    });

    const timeout = setTimeout(() => readyReject?.(new Error('MCPWorkers credential broker helper readiness timed out.')), HELPER_READY_TIMEOUT_MS);
    try {
      await readyPromise;
    } finally {
      clearTimeout(timeout);
    }
  };

  return {
    path: pipePath,
    capability,
    async setManagerPid(pid) {
      if (closed) throw new Error('MCPWorkers credential broker is closed.');
      if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('MCPWorkers Manager process ID is invalid.');
      await startHelper(pid);
    },
    async close() {
      if (closed) return;
      closed = true;
      lines?.close();
      if (!child || child.exitCode !== null) return;
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          child?.kill();
          resolve();
        }, 2_000);
        child?.once('exit', () => {
          clearTimeout(timeout);
          resolve();
        });
        child?.kill();
      });
    },
  };
}
