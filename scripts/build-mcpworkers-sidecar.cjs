const fs = require('node:fs/promises');
const path = require('node:path');
const { createRequire } = require('node:module');
const repositoryRoot = path.resolve(__dirname, '..');

const siblingManagerRepository = path.join(repositoryRoot, '..', 'MCPWorkers');
const nestedManagerRepository = path.join(repositoryRoot, 'MCPWorkers');
const managerRepository = path.resolve(
  process.env.MCPWORKERS_REPO ||
    (require('node:fs').existsSync(path.join(siblingManagerRepository, 'platform', 'worker-manager', 'package.json'))
      ? siblingManagerRepository
      : nestedManagerRepository),
);
const managerRoot = path.join(managerRepository, 'platform', 'worker-manager');
const managerEntry = path.join(managerRoot, 'src', 'cli.ts');
const toolRouterRoot = path.join(managerRepository, 'platform', 'tool-router');
const toolRouterPackagePath = path.join(toolRouterRoot, 'package.json');
const toolRouterEntry = path.join(toolRouterRoot, 'src', 'caller-admin-cli.ts');
const toolRouterOutputDirectory = path.join(repositoryRoot, 'dist-electron', 'mcpworkers-tool-router');
const toolRouterOutputFile = path.join(toolRouterOutputDirectory, 'main.js');
const outputDirectory = path.join(repositoryRoot, 'dist-electron', 'mcpworkers-manager');
const outputFile = path.join(outputDirectory, 'manager.mjs');

async function resolvePackageRoot(packageRequire, packageName) {
  let current = path.dirname(packageRequire.resolve(packageName));
  while (true) {
    const packageJsonPath = path.join(current, 'package.json');
    try {
      const dependency = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));
      if (dependency.name === packageName) return current;
    } catch {
      // Continue walking toward the package root.
    }
    const parent = path.dirname(current);
    if (parent === current) throw new Error('Missing MCPWorkers sidecar dependency: ' + packageName);
    current = parent;
  }
}

async function main() {
  const packagePath = path.join(managerRoot, 'package.json');
  let managerPackage;
  try {
    managerPackage = JSON.parse(await fs.readFile(packagePath, 'utf8'));
  } catch {
    throw new Error(
      'MCPWorkers Manager source was not found. Set MCPWORKERS_REPO or place the MCPWorkers repository beside DevKit.',
    );
  }

  if (managerPackage.name !== '@mcpworkers/manager' || !managerPackage.engines?.node) {
    throw new Error('The selected MCPWorkers source does not match the supported Manager package.');
  }

  const entryStat = await fs.stat(managerEntry);
  if (!entryStat.isFile()) throw new Error('MCPWorkers Manager CLI entrypoint is missing.');
  const cliSource = await fs.readFile(managerEntry, 'utf8');
  const pathsSource = await fs.readFile(path.join(managerRoot, 'src', 'paths.ts'), 'utf8');
  const apiSource = await fs.readFile(path.join(managerRoot, 'src', 'api', 'server.ts'), 'utf8');
  const externalClientsSource = await fs.readFile(path.join(managerRoot, 'src', 'external-clients.ts'), 'utf8');
  const provisioningStorePath = path.join(managerRoot, 'src', 'package-provisioning-store.ts');
  const provisioningStoreExists = await fs.stat(provisioningStorePath)
    .then((stat) => stat.isFile())
    .catch(() => false);

  if (!cliSource.includes('DEVKIT_MCPWORKERS_SHUTDOWN_PIPE')
    || !pathsSource.includes('MCPWORKERS_DATA_ROOT')) {
    throw new Error('MCPWorkers source is missing the required DevKit Runtime shutdown/data-root contract.');
  }
  if (!apiSource.includes('/v1/package-provisioning/operations')
    || !externalClientsSource.includes('workers.packages.provision')
    || !provisioningStoreExists) {
    throw new Error(
      'The selected MCPWorkers source does not provide Package Provisioning v1. Set MCPWORKERS_REPO to a compatible MCPWorkers checkout.',
    );
  }

  const managerRequire = createRequire(packagePath);
  const { build } = managerRequire(managerRequire.resolve('esbuild'));
  let toolRouterPackage;
  try {
    toolRouterPackage = JSON.parse(await fs.readFile(toolRouterPackagePath, 'utf8'));
  } catch {
    throw new Error('MCPWorkers Tool Router source was not found in the selected MCPWorkers repository.');
  }
  if (toolRouterPackage.name !== '@mcpworkers/tool-router') {
    throw new Error('The selected MCPWorkers source does not contain the supported Tool Router package.');
  }
  const toolRouterStat = await fs.stat(toolRouterEntry);
  if (!toolRouterStat.isFile()) throw new Error('MCPWorkers Tool Router CLI entrypoint is missing.');

  await fs.rm(outputDirectory, { recursive: true, force: true });
  await fs.mkdir(outputDirectory, { recursive: true });
  await build({
    entryPoints: [managerEntry],
    bundle: true,
    packages: 'bundle',
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['yauzl'],
    outfile: outputFile,
    sourcemap: false,
    minify: false,
    legalComments: 'none',
    logLevel: 'warning',
  });

  const yauzlRoot = await resolvePackageRoot(managerRequire, 'yauzl');
  const vendorYauzl = path.join(outputDirectory, 'vendor', 'yauzl');
  await fs.mkdir(path.dirname(vendorYauzl), { recursive: true });
  await fs.cp(yauzlRoot, vendorYauzl, { recursive: true, errorOnExist: true });

  const yauzlRequire = createRequire(path.join(yauzlRoot, 'package.json'));
  for (const packageName of ['pend', 'buffer-crc32']) {
    const source = await resolvePackageRoot(yauzlRequire, packageName);
    const destination = path.join(vendorYauzl, 'node_modules', packageName);
    await fs.cp(source, destination, { recursive: true, errorOnExist: true });
  }

  const bundledSource = await fs.readFile(outputFile, 'utf8');
  const rewrittenBundle = bundledSource.replace(
    /from ["']yauzl["']/u,
    'from "./vendor/yauzl/index.js"',
  );
  if (rewrittenBundle === bundledSource) {
    throw new Error('Could not resolve the external yauzl import in the MCPWorkers sidecar bundle.');
  }
  await fs.writeFile(outputFile, rewrittenBundle, 'utf8');

  const outputStat = await fs.stat(outputFile);
  if (!outputStat.isFile() || outputStat.size < 100_000) {
    throw new Error('MCPWorkers Manager sidecar bundle is missing or unexpectedly small.');
  }

  await fs.rm(toolRouterOutputDirectory, { recursive: true, force: true });
  await fs.mkdir(toolRouterOutputDirectory, { recursive: true });
  await build({
    entryPoints: [toolRouterEntry],
    bundle: true,
    packages: 'bundle',
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile: toolRouterOutputFile,
    sourcemap: false,
    minify: false,
    legalComments: 'none',
    logLevel: 'warning',
  });

  const toolRouterOutputStat = await fs.stat(toolRouterOutputFile);
  if (!toolRouterOutputStat.isFile() || toolRouterOutputStat.size < 50_000) {
    throw new Error('MCPWorkers Tool Router caller CLI bundle is missing or unexpectedly small.');
  }

  const toolRouterServiceEntry = path.join(toolRouterRoot, 'src', 'main.ts');
  const toolRouterServiceOutputFile = path.join(toolRouterOutputDirectory, 'service.mjs');
  const toolRouterServiceStat = await fs.stat(toolRouterServiceEntry);
  if (!toolRouterServiceStat.isFile()) {
    throw new Error('MCPWorkers Tool Router service entrypoint is missing.');
  }
  await build({
    entryPoints: [toolRouterServiceEntry],
    bundle: true,
    packages: 'bundle',
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile: toolRouterServiceOutputFile,
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
    },
    sourcemap: false,
    minify: false,
    legalComments: 'none',
    logLevel: 'warning',
  });

  const toolRouterServiceOutputStat = await fs.stat(toolRouterServiceOutputFile);
  if (!toolRouterServiceOutputStat.isFile() || toolRouterServiceOutputStat.size < 50_000) {
    throw new Error('MCPWorkers Tool Router service bundle is missing or unexpectedly small.');
  }

  // The Router dynamically imports three allowlisted Manager runtime modules.
  // Package the compiled module tree and its only external runtime dependency
  // so packaged DevKit does not depend on a sibling source checkout.
  const managerRuntimeOutputDirectory = path.join(repositoryRoot, 'dist-electron', 'mcpworkers-worker-manager-runtime');
  const managerRuntimeDistOutput = path.join(managerRuntimeOutputDirectory, 'dist');
  const managerRuntimePackagePath = path.join(managerRuntimeOutputDirectory, 'package.json');
  const managerDistDirectory = path.join(managerRoot, 'dist');
  const managerDistStat = await fs.stat(managerDistDirectory).catch(() => null);
  if (!managerDistStat?.isDirectory()) {
    throw new Error('MCPWorkers Worker Manager dist is missing. Build platform/worker-manager before packaging Tool Router.');
  }

  await fs.rm(managerRuntimeOutputDirectory, { recursive: true, force: true });
  await fs.mkdir(path.join(managerRuntimeDistOutput, 'secrets'), { recursive: true });
  await fs.writeFile(managerRuntimePackagePath, JSON.stringify({ type: 'module' }, null, 2) + String.fromCharCode(10), 'utf8');
  for (const moduleBuild of [
    { entry: path.join(managerDistDirectory, 'paths.js'), output: path.join(managerRuntimeDistOutput, 'paths.js') },
    { entry: path.join(managerDistDirectory, 'external-clients.js'), output: path.join(managerRuntimeDistOutput, 'external-clients.js') },
    { entry: path.join(managerDistDirectory, 'secrets', 'manager.js'), output: path.join(managerRuntimeDistOutput, 'secrets', 'manager.js') },
  ]) {
    await build({
      entryPoints: [moduleBuild.entry],
      bundle: true,
      packages: 'bundle',
      platform: 'node',
      format: 'esm',
      target: 'node22',
      outfile: moduleBuild.output,
      sourcemap: false,

      legalComments: 'none',
      logLevel: 'warning',
    });
  }

  for (const requiredModule of [
    'paths.js',
    'external-clients.js',
    'secrets/manager.js',

  ]) {
    const requiredPath = path.join(managerRuntimeDistOutput, requiredModule);
    const requiredStat = await fs.stat(requiredPath).catch(() => null);
    if (!requiredStat?.isFile()) {
      throw new Error('Packaged Worker Manager runtime is missing required module: ' + requiredModule);
    }
  }

  process.stdout.write(
    'Built MCPWorkers Manager ' + managerPackage.version +
    ' sidecar (' + outputStat.size + ' bytes), Tool Router ' + toolRouterPackage.version +
    ' caller CLI (' + toolRouterOutputStat.size + ' bytes) and service (' +
    toolRouterServiceOutputStat.size + ' bytes), plus Worker Manager runtime modules from ' +
    managerRepository + '.\n',
  );
}

main().catch((error) => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
  process.exitCode = 1;
});
