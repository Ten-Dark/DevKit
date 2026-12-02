const { spawnSync } = require('node:child_process')
const path = require('node:path')

const managerRoot = process.env.MCPWORKERS_REPO
if (!managerRoot) {
  throw new Error('Set MCPWORKERS_REPO to the exact compatible MCPWorkers checkout before running this acceptance test.')
}

const managerPackage = path.join(path.resolve(managerRoot), 'platform', 'worker-manager')
const integrationScript = path.join(__dirname, 'test-mcpworkers-provisioning-integration.mjs')
const child = spawnSync(process.execPath, ['--import', 'tsx/esm', integrationScript], {
  cwd: managerPackage,
  env: process.env,
  stdio: 'inherit',
  windowsHide: true,
})

if (child.error) throw child.error
process.exitCode = child.status ?? 1
