import type { ServiceAdapter } from '../core/adapter-registry.js'
import type { HealthCheckResult, ProcessObservation } from '../core/contracts.js'
import type { McpWorkersToolRouterRuntime } from './mcpworkers-tool-router-runtime.js'

export function createMcpWorkersToolRouterAdapter(runtime: McpWorkersToolRouterRuntime): ServiceAdapter {
  return {
    id: 'mcpworkers.tool-router',
    version: '1.0.0',
    platforms: ['win32'],
    capabilities: ['status', 'health', 'start', 'stop'],
    validateConfig(config) {
      if (!config || typeof config !== 'object' || Array.isArray(config) || Object.keys(config).length > 0) {
        return { valid: false, errors: ['MCPWorkers Tool Router adapter config must be an empty object.'] }
      }
      return { valid: true, errors: [] }
    },
    async getStatus(): Promise<ProcessObservation> {
      return runtime.getProcessObservation()
    },
    async healthCheck(): Promise<HealthCheckResult[]> {
      const result = await runtime.checkHealth()
      return [{
        id: 'mcpworkers-tool-router-http',
        type: 'http',
        state: result.state,
        checkedAt: new Date().toISOString(),
        durationMs: 0,
        message: result.detail,
      }]
    },
    async start() {
      const state = await runtime.start()
      if (state.state !== 'managed') throw new Error(state.detail)
      return runtime.getProcessObservation()
    },
    async stop() {
      const state = await runtime.shutdown()
      if (state.state === 'blocked') throw new Error(state.detail)
      return runtime.getProcessObservation()
    },
  }
}
