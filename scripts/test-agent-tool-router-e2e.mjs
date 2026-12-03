import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Duplex, PassThrough } from 'node:stream'
import express from 'express'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const repoRoot = path.resolve(import.meta.dirname, '..')
const mcpworkersRoot = process.env.MCPWORKERS_REPO
const aggregatorRoot = process.env.AGGREGATOR_REPO
if (!mcpworkersRoot || !aggregatorRoot) {
  throw new Error('Set MCPWORKERS_REPO and AGGREGATOR_REPO to the local repository roots before running this isolated integration test.')
}

const load = async filePath => await import(pathToFileURL(filePath).href)
const { createToolRouterService } = await load(path.join(mcpworkersRoot, 'platform', 'tool-router', 'dist', 'service.js'))
const { ToolRouterSessionManager } = await load(path.join(aggregatorRoot, 'dist-electron', 'main', 'mcp', 'tool-router-session-manager.js'))
const { ToolRouterControlChannel } = await load(path.join(aggregatorRoot, 'dist-electron', 'main', 'mcp', 'tool-router-control-channel.js'))
const { AggregatorControlPipe } = await load(path.join(repoRoot, 'dist-electron', 'main', 'integrations', 'aggregator-control-pipe.js'))

const directory = await mkdtemp(path.join(os.tmpdir(), 'devkit-aggregator-tool-router-e2e-'))
const managerToken = 'fixture-manager-read-token'
const workerToken = 'fixture-worker-endpoint-token'
let workerCallCount = 0

const workerApp = express()
workerApp.disable('x-powered-by')
workerApp.use(express.json({ limit: '1mb', strict: true }))
const workerTool = {
  name: 'fixture_agent_ask',
  description: 'Execute a bounded fixture Worker task.',
  inputSchema: {
    type: 'object',
    properties: { prompt: { type: 'string' } },
    required: ['prompt'],
    additionalProperties: false,
  },
}
workerApp.post('/mcp', async (request, response) => {
  if (request.header('authorization') !== 'Bearer ' + workerToken) {
    response.sendStatus(401)
    return
  }
  const worker = new Server({ name: 'fixture-worker', version: '1.0.0' }, { capabilities: { tools: {} } })
  worker.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [workerTool] }))
  worker.setRequestHandler(CallToolRequestSchema, async mcpRequest => {
    workerCallCount += 1
    return {
      content: [{ type: 'text', text: 'fixture-result:' + String(mcpRequest.params.arguments?.prompt ?? '') }],
    }
  })
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true })
  try {
    await worker.connect(transport)
    await transport.handleRequest(request, response, request.body)
  } finally {
    await transport.close().catch(() => undefined)
    await worker.close().catch(() => undefined)
  }
})

const workerServer = createServer(workerApp)
await new Promise((resolve, reject) => {
  workerServer.once('error', reject)
  workerServer.listen(0, '127.0.0.1', resolve)
})
const workerPort = workerServer.address().port
const workerEndpoint = 'http://127.0.0.1:' + workerPort + '/mcp'

const managerRequests = []
const managerApp = express()
managerApp.disable('x-powered-by')
managerApp.get('/v1/definitions', (request, response) => {
  managerRequests.push(request.path)
  if (request.header('authorization') !== 'Bearer ' + managerToken) return response.sendStatus(401)
  response.json({
    definitions: [{
      id: 'fixture-worker',
      metadata: {
        toolCalling: {
          endpoint: workerEndpoint,
          toolContractVersion: '1.0.0',
          requiredCapabilities: ['mcp.http', 'mcp.http.auth.bearer'],
          authCredentialId: 'fixture-worker-token',
          allowedTools: ['fixture_agent_ask'],
        },
      },
    }],
  })
})
managerApp.get('/v1/instances', (request, response) => {
  managerRequests.push(request.path)
  if (request.header('authorization') !== 'Bearer ' + managerToken) return response.sendStatus(401)
  response.json({
    instances: [{
      instanceId: '8d7b4a1f-6f1b-4d1f-9f31-7c19a6c4b012',
      definitionId: 'fixture-worker',
      enabled: true,
      runtimeState: 'running',
      healthState: 'healthy',
      verifiedCapabilities: ['mcp.http', 'mcp.http.auth.bearer'],
    }],
  })
})
const managerServer = createServer(managerApp)
await new Promise((resolve, reject) => {
  managerServer.once('error', reject)
  managerServer.listen(0, '127.0.0.1', resolve)
})
const managerPort = managerServer.address().port

const secretRequests = []
const service = createToolRouterService({
  managerBaseUrl: 'http://127.0.0.1:' + managerPort,
  callerStorePath: path.join(directory, 'callers.json'),
  auditPath: path.join(directory, 'audit.jsonl'),
  secrets: {
    async getSecret(request) {
      secretRequests.push(request)
      if (request.workerId === 'mcpworkers-manager' && request.credentialId === 'tool-router-manager-read') return managerToken
      if (request.workerId === 'fixture-worker' && request.credentialId === 'fixture-worker-token') return workerToken
      throw new Error('Unexpected secret request.')
    },
  },
})

let devkitPipe
let aggregatorChannel
let aggregatorSessions
let serviceStarted = false
try {
  await service.checkManager()
  const address = await service.listen()
  serviceStarted = true
  const caller = await service.authorizer.create({
    callerId: 'devkit-e2e-profile',
    allowedTools: ['fixture-worker__fixture_agent_ask'],
  })

  const toAggregator = new PassThrough()
  const toDevkit = new PassThrough()
  aggregatorSessions = new ToolRouterSessionManager()
  aggregatorChannel = new ToolRouterControlChannel({
    input: toAggregator,
    output: toDevkit,
    sessions: aggregatorSessions,
  })
  aggregatorChannel.start()

  devkitPipe = new AggregatorControlPipe(Duplex.from({
    writable: toAggregator,
    readable: toDevkit,
  }))
  devkitPipe.start()
  await devkitPipe.waitUntilReady()

  const connected = await devkitPipe.request('tool-router.connect', {
    profileId: 'fixture-project-profile',
    endpoint: 'http://127.0.0.1:' + address.port + '/mcp',
    callerToken: caller.token,
  })
  assert.equal(connected.connected, true)
  assert.deepEqual(connected.toolNames, ['fixture-worker__fixture_agent_ask'])
  assert.equal(JSON.stringify(connected).includes(caller.token), false)

  const result = await aggregatorSessions.callTool('fixture-project-profile', 'fixture-worker__fixture_agent_ask', {
    prompt: 'first authenticated worker round trip',
  })
  assert.deepEqual(result.content, [{
    type: 'text',
    text: 'fixture-result:first authenticated worker round trip',
  }])

  const denied = await aggregatorSessions.callTool('fixture-project-profile', 'fixture-worker__not-allowed', {})
  assert.equal(denied.isError, true)
  assert.equal(workerCallCount, 1)

  const disconnected = await devkitPipe.request('tool-router.disconnect', {
    profileId: 'fixture-project-profile',
  })
  assert.equal(disconnected.disconnected, true)
  assert.deepEqual(aggregatorSessions.getConnectedProfiles(), [])

  const callerState = await readFile(path.join(directory, 'callers.json'), 'utf8')
  assert.equal(callerState.includes(caller.token), false)
  const audit = (await readFile(path.join(directory, 'audit.jsonl'), 'utf8')).trim().split('\n')
  assert.equal(audit.length, 1)
  assert.ok(audit.every(line => !line.includes('first authenticated worker round trip')))
  assert.ok(!JSON.stringify(secretRequests).includes(workerToken))
  assert.ok(managerRequests.includes('/v1/definitions'))
  assert.ok(managerRequests.includes('/v1/instances'))

  process.stdout.write('PASS: DevKit control pipe -> Aggregator MCP client -> authenticated MCPWorkers Tool Router -> fixture Worker; discovery, authorized call, denied call, audit and session cleanup verified.\n')

} finally {
  devkitPipe?.close()
  await aggregatorChannel?.close()
  await aggregatorSessions?.closeAll().catch(() => undefined)
  if (serviceStarted) await service.close().catch(() => undefined)
  await Promise.all([
    new Promise(resolve => managerServer.close(() => resolve())),
    new Promise(resolve => workerServer.close(() => resolve())),
  ])
  await rm(directory, { recursive: true, force: true })
}
