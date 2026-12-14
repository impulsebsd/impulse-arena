/**
 * Origin of the Cloudflare Worker that hosts rooms.
 * `npx wrangler dev` from server/ serves http://127.0.0.1:8787.
 * After `npx wrangler deploy`, set this to the printed https origin and rebuild the static site.
 */
export const NET_SERVER_URL = 'https://impulse-arena.bcroteau23.workers.dev'

export function resolveServerUrl(): string {
  const query = new URLSearchParams(location.search).get('server')
  const base = (query || NET_SERVER_URL).replace(/\/$/, '')
  return base
}

export function socketUrl(code: string, name: string): string {
  const http = resolveServerUrl()
  const ws = http.replace(/^http/i, 'ws')
  return `${ws}/ws/${encodeURIComponent(code)}?name=${encodeURIComponent(name)}`
}

export const ACCENTS = ['#d6f25c', '#e23b32', '#f0e6d4', '#ff6b3d', '#c8c2b6', '#e2a15c', '#8c2f3b', '#eef6c8']
