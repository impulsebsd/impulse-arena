import type { MapId, ScoreRow, Settings } from './types'

const SETTINGS_KEY = 'impulse-arena-settings-v1'
const SCORES_KEY = 'impulse-arena-scores-v1'

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1,
  invertY: false,
  quality: 'auto',
  volume: 0.85,
  music: 0.4,
  autoFire: false,
  autoFireTouched: false,
  map: 'crucible',
  tutorialDone: false,
}

function readJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* private mode or a full quota */
  }
}

export function loadSettings(): Settings {
  const saved = readJSON<Partial<Settings>>(SETTINGS_KEY)
  return { ...DEFAULT_SETTINGS, ...saved }
}

export function saveSettings(settings: Settings) {
  writeJSON(SETTINGS_KEY, settings)
}

export function loadScores(): ScoreRow[] {
  const rows = readJSON<ScoreRow[]>(SCORES_KEY)
  if (!Array.isArray(rows)) return []
  return rows
    .filter((row) => row && typeof row.score === 'number' && typeof row.map === 'string')
    .slice(0, 8)
}

export function saveScore(row: ScoreRow): { rows: ScoreRow[]; rank: number | null } {
  if (row.score <= 0) return { rows: loadScores(), rank: null }
  const rows = loadScores()
  rows.push(row)
  rows.sort((a, b) => b.score - a.score || b.wave - a.wave)
  const trimmed = rows.slice(0, 8)
  writeJSON(SCORES_KEY, trimmed)
  const rank = trimmed.findIndex((item) => item.at === row.at && item.score === row.score)
  return { rows: trimmed, rank: rank >= 0 ? rank + 1 : null }
}
