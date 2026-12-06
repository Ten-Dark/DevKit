import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { createInterface, type Interface as ReadLineInterface } from 'node:readline';

const PIPE_PREFIX = '\\\\.\\pipe\\devkit-mcpworkers-tool-router-unlock-';
const MAX_PASSWORD_BYTES = 4_096;
const HELPER_TIMEOUT_MS = 15_000;

export interface McpWorkersToolRouterUnlockHandoff {
  readonly pipePath: string;
  complete(routerPid: number, password: Buffer): Promise<void>;
  close(): Promise<void>;
}

function waitForLine(
  lines: ReadLineInterface,
  child: ChildProcess,
  timeoutMs: number,
): Promise<string> {
  return new Promise((resolveLine, rejectLine) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      rejectLine(new Error('Tool Router unlock helper exited before completing the handoff.'));
      return;
    }
    const timer = setTimeout(() => finish(new Error('Tool Router unlock helper timed out.')), timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      lines.off('line', onLine);
      child.off('error', onError);
      child.off('exit', onExit);
    };
    const finish = (error?: Error, line?: string) => {
      cleanup();
      if (error) rejectLine(error);
      else resolveLine(line ?? '');
    };
    const onLine = (line: string) => finish(undefined, line);
    const onError = () => finish(new Error('Tool Router unlock helper could not be started.'));
    const onExit = () => finish(new Error('Tool Router unlock helper exited before completing the handoff.'));
    lines.once('line', onLine);
    child.once('error', onError);
    child.once('exit', onExit);
  });
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<number> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode);
  if (child.signalCode !== null) return Promise.resolve(1);
  return new Promise((resolveExit, rejectExit) => {
    const timer = setTimeout(() => finish(new Error('Tool Router unlock helper did not exit.')), timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      child.off('exit', onExit);
      child.off('error', onError);
    };
    const finish = (error?: Error, code?: number | null) => {
      cleanup();
      if (error) rejectExit(error);
      else resolveExit(code ?? 1);
    };
    const onExit = (code: number | null) => finish(undefined, code);
    const onError = () => finish(new Error('Tool Router unlock helper failed.'));
    child.once('exit', onExit);
    child.once('error', onError);
  });
}

async function writePasswordFrame(child: ChildProcess, password: Buffer): Promise<void> {
  if (!child.stdin) throw new Error('Tool Router unlock helper has no input channel.');
  const frame = Buffer.allocUnsafe(4 + password.length);
  frame.writeUInt32LE(password.length, 0);
  password.copy(frame, 4);
  try {
    await new Promise<void>((resolveWrite, rejectWrite) => {
      child.stdin!.once('error', rejectWrite);
      child.stdin!.end(frame, () => resolveWrite());
    });
  } finally {
    frame.fill(0);
  }
}

export async function createMcpWorkersToolRouterUnlockHandoff(
  helperPath: string,
): Promise<McpWorkersToolRouterUnlockHandoff> {
  const resolvedHelperPath = resolve(helperPath);
  const helperStat = await lstat(resolvedHelperPath);
  if (!helperStat.isFile() || helperStat.isSymbolicLink()
    || basename(resolvedHelperPath).toLowerCase() !== 'devkit.toolrouterunlock.exe') {
    throw new Error('The packaged Tool Router unlock helper is missing or unsafe.');
  }

  const pipePath = PIPE_PREFIX + randomUUID().replace(/-/gu, '');
  let child: ChildProcess | undefined;
  let completed = false;

  return {
    pipePath,
    async complete(routerPid, password) {
      if (completed) throw new Error('The one-time Tool Router unlock handoff has already been consumed.');
      completed = true;
      try {
        if (!Number.isSafeInteger(routerPid) || routerPid <= 0) {
          throw new Error('Tool Router process identity is unavailable for the unlock handoff.');
        }
        if (!Buffer.isBuffer(password) || password.length < 1 || password.length > MAX_PASSWORD_BYTES
          || password.includes(0) || password.includes(10) || password.includes(13)) {
          throw new Error('The one-time KeePassXC unlock payload is invalid.');
        }

        child = spawn(resolvedHelperPath, [pipePath, String(routerPid)], {
          stdio: ['pipe', 'pipe', 'ignore'],
          windowsHide: true,
        });
        if (!child.stdout) throw new Error('Tool Router unlock helper has no status channel.');
        const lines = createInterface({ input: child.stdout });

        try {
          const ready = await waitForLine(lines, child, HELPER_TIMEOUT_MS);
          if (ready !== 'READY') throw new Error('helper-status:' + ready);
          await writePasswordFrame(child, password);
          const done = await waitForLine(lines, child, HELPER_TIMEOUT_MS);
          if (done !== 'DONE') throw new Error('helper-status:' + done);
          const exitCode = await waitForExit(child, HELPER_TIMEOUT_MS);
          if (exitCode !== 0) throw new Error('Tool Router unlock helper failed to complete the handoff.');
        } finally {
          lines.close();
        }
      } catch (error) {
        child?.kill();
        const detail = error instanceof Error && /^helper-status:ERROR:[A-Z_]+$/u.test(error.message)
          ? ' (' + error.message.slice('helper-status:'.length) + ')'
          : '';
        throw new Error('The one-time Tool Router KeePassXC unlock handoff failed' + detail + '.', { cause: error });
      } finally {
        password.fill(0);
      }
    },
    async close() {
      if (!child || child.exitCode !== null || child.signalCode !== null) return;
      child.kill();
      await waitForExit(child, 2_000).catch(() => undefined);
    },
  };
}
