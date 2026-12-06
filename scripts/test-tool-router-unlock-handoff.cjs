const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

const helperPath = path.resolve('resources/native/DevKit.ToolRouterUnlock.exe');
const expectedPassword = 'unit-test-only-unlock-value';
const routerSource = [
  "const net = require('node:net');",
  "const pipePath = process.env.MCPWORKERS_TOOL_ROUTER_KEEPASSXC_UNLOCK_PIPE;",
  "const expected = process.env.TEST_EXPECTED_UNLOCK;",
  "const deadline = Date.now() + 15000;",
  "let socket;",
  "function connect() {",
  "  socket = net.createConnection(pipePath);",
  "  socket.once('connect', () => socket.write(Buffer.from('DTRU1\\n', 'ascii')));",
  "  socket.once('error', () => { socket?.destroy(); if (Date.now() < deadline) setTimeout(connect, 100); else process.exitCode = 2; });",
  "  let buffer = Buffer.alloc(0);",
  "  socket.on('data', chunk => {",
  "    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');",
  "    const next = Buffer.concat([buffer, bytes]); buffer.fill(0); bytes.fill(0); buffer = next;",
  "    if (buffer.length < 4) return;",
  "    const length = buffer.readUInt32LE(0);",
  "    if (length < 1 || length > 4096) { process.exitCode = 3; return; }",
  "    if (buffer.length < 4 + length) return;",
  "    const received = Buffer.from(buffer.subarray(4, 4 + length));",
  "    const valid = received.toString('utf8') === expected;",
  "    received.fill(0); buffer.fill(0); socket.destroy();",
  "    process.stdout.write(valid ? 'PASS' : 'FAIL', () => { process.exitCode = valid ? 0 : 4; });",
  "  });",
  "  socket.once('end', () => { buffer.fill(0); process.stdout.write('NO_PASSWORD', () => { process.exitCode = 5; }); });",
  "}",
  "connect();",
].join('\n');

async function waitForOutput(stream, child, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => finish(new Error('Router test process timed out.')), timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      stream.off('data', onData);
      child.off('exit', onExit);
      child.off('error', onError);
    };
    const finish = (error, value) => {
      cleanup();
      if (error) reject(error);
      else resolve(value);
    };
    const onData = chunk => {
      output += chunk.toString('utf8');
      if (output.length > 1024) return finish(new Error('Router test output exceeded its limit.'));
      if (output.includes('PASS') || output.includes('FAIL') || output.includes('NO_PASSWORD')) finish(undefined, output);
    };
    const onExit = code => finish(undefined, output + '\n[exit:' + code + ']');
    const onError = () => finish(new Error('Router test process failed.'));
    stream.on('data', onData);
    child.once('exit', onExit);
    child.once('error', onError);
  });
}

function startRouter(pipePath) {
  return spawn(process.execPath, ['-e', routerSource], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      ...process.env,
      MCPWORKERS_TOOL_ROUTER_KEEPASSXC_UNLOCK_PIPE: pipePath,
      TEST_EXPECTED_UNLOCK: expectedPassword,
    },
  });
}

async function main() {
  if (process.platform !== 'win32') {
    throw new Error('The Tool Router unlock handoff integration test is Windows-only.');
  }

  const { createMcpWorkersToolRouterUnlockHandoff } = await import(
    '../dist-electron/main/integrations/mcpworkers-tool-router-unlock-handoff.js'
  );

  const handoff = await createMcpWorkersToolRouterUnlockHandoff(helperPath);
  const router = startRouter(handoff.pipePath);
  const routerOutput = waitForOutput(router.stdout, router);
  const password = Buffer.from(expectedPassword, 'utf8');
  try {
    await handoff.complete(router.pid, password);
    assert.ok(password.every(byte => byte === 0), 'handoff input buffer must be zeroized');
    const output = await routerOutput;
    assert.match(output, /PASS/u, 'only the Router process should receive the unlock payload');
  } finally {
    await handoff.close();
    if (router.exitCode === null) router.kill();
  }

  const rejectedHandoff = await createMcpWorkersToolRouterUnlockHandoff(helperPath);
  const rejectedRouter = startRouter(rejectedHandoff.pipePath);
  const rejectedRouterOutput = waitForOutput(rejectedRouter.stdout, rejectedRouter);
  const rejectedPassword = Buffer.from(expectedPassword, 'utf8');
  try {
    await assert.rejects(
      rejectedHandoff.complete(rejectedRouter.pid + 1, rejectedPassword),
      /one-time Tool Router KeePassXC unlock handoff failed/u,
    );
    assert.ok(rejectedPassword.every(byte => byte === 0), 'rejected handoff input buffer must be zeroized');
    const output = await rejectedRouterOutput;
    assert.match(output, /NO_PASSWORD/u, 'a PID mismatch must not transfer the unlock payload');
  } finally {
    await rejectedHandoff.close();
    if (rejectedRouter.exitCode === null) rejectedRouter.kill();
  }
}

main().catch(error => {
  process.stderr.write(error instanceof Error ? error.message + '\n' : 'Tool Router unlock handoff test failed.\n');
  process.exitCode = 1;
});
