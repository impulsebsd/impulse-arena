import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const esbuild = resolve(root, 'server/node_modules/esbuild/bin/esbuild')
const tmp = resolve(root, 'server/.tmp')
mkdirSync(tmp, { recursive: true })

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('npx', ['tsc', '--noEmit', '-p', 'server'])
run(esbuild, ['tests/sim.test.ts', '--bundle', '--platform=node', '--format=esm', `--outfile=${tmp}/sim.mjs`])
run(process.execPath, [`${tmp}/sim.mjs`])
run(esbuild, [
  'server/src/index.ts',
  '--bundle',
  '--format=esm',
  '--platform=neutral',
  '--external:cloudflare:workers',
  `--outfile=${tmp}/worker.mjs`,
])
run(esbuild, [
  'tests/net-wire.ts',
  '--bundle',
  '--platform=node',
  '--format=esm',
  '--external:miniflare',
  `--outfile=${tmp}/wire.mjs`,
])
run(process.execPath, [`${tmp}/wire.mjs`])
