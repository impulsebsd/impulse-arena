/// <reference types="vite/client" />

import type { ArenaApi } from './game/types'

declare global {
  interface Window {
    __ARENA__?: ArenaApi
  }
}

export {}
