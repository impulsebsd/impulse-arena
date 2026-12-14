import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'

const canvas = {
  width: 8,
  height: 8,
  style: {},
  getContext() {
    return new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === 'measureText') return () => ({ width: 8 })
          if (prop === 'canvas') return canvas
          return () => undefined
        },
        set() {
          return true
        },
      },
    )
  },
}

globalThis.document = {
  createElement() {
    return canvas
  },
}

await build({
  entryPoints: [new URL('./dump-entry.ts', import.meta.url).pathname],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: '/tmp/dump-layouts.mjs',
  logLevel: 'silent',
})

await import('/tmp/dump-layouts.mjs')
writeFileSync('/tmp/dump-layouts.ok', 'ok')
