# Impulse Arena realtime server

A Cloudflare Worker with one Durable Object per room. The static client on GitHub Pages stays where it is. This process only relays authoritative match state over hibernating WebSockets.

The room ticks at 25 Hz while a match is running. Clients send a compact binary input. The server owns co-op waves, enemy health, hit checks, revives, deathmatch score, and pickups.

## Deploy

From this directory:

```bash
npm install
npx wrangler login
npx wrangler deploy
```

Wrangler prints the Worker URL, like `https://impulse-arena.<account>.workers.dev`.

Then set the client constant `NET_SERVER_URL` in `src/net/config.ts` to that origin (no trailing slash) and rebuild the GitHub Pages site. Do not commit a secret. The Worker has none.

`wrangler deploy` is the only deploy step. Migrations for the `Room` and `Directory` Durable Objects are already in `wrangler.toml`.

## Local play

Terminal 1, from this directory:

```bash
npm install
npx wrangler dev --port 8787 --ip 127.0.0.1
```

Terminal 2, from the repo root:

```bash
npm install
npm run dev
```

`NET_SERVER_URL` already points at `http://127.0.0.1:8787`. Open the printed Vite URL, choose Co-op or Deathmatch, and use a second browser profile (or a second device on the same machine) to join the room code.

A share link looks like `http://127.0.0.1:5173/impulse-arena/?room=ABCDE`. Add `&server=http://127.0.0.1:8787` only if the client constant was changed.

## Checks

The root `npm run test:net` installs this package if needed, typechecks it, and runs two WebSocket clients against a local Miniflare session of this Worker. It covers join, movement, hits, damage, a co-op wave, and score.
