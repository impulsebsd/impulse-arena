import type { MatchMode, RosterEntry, WorldSnap } from '../../shared/protocol'
import { PlayerFlags } from '../../shared/protocol'
import { ACCENTS } from './config'

const KIND = ['Skitter', 'Caster', 'Bulwark', 'Warden']

export class NetHud {
  private readonly feed: HTMLElement
  private readonly board: HTMLElement
  private readonly revive: HTMLElement
  private readonly down: HTMLElement
  private readonly scores: HTMLButtonElement
  private readonly rejoin: HTMLElement
  private lines: HTMLElement[] = []

  constructor(private readonly onCloseBoard: () => void, private readonly onScores: () => void) {
    this.feed = document.createElement('ol')
    this.feed.id = 'net-feed'
    this.board = document.createElement('section')
    this.board.id = 'net-board'
    this.board.hidden = true
    this.revive = document.createElement('div')
    this.revive.id = 'net-revive'
    this.revive.hidden = true
    this.down = document.createElement('div')
    this.down.id = 'net-down'
    this.down.hidden = true
    this.down.textContent = 'Down. A teammate can bring you back.'
    this.scores = document.createElement('button')
    this.scores.id = 'net-scores'
    this.scores.type = 'button'
    this.scores.textContent = 'Scores'
    this.scores.hidden = true
    this.scores.addEventListener('click', () => this.onScores())
    this.rejoin = document.createElement('p')
    this.rejoin.id = 'net-rejoin'
    this.rejoin.hidden = true
    document.body.append(this.feed, this.board, this.revive, this.down, this.scores, this.rejoin)
  }

  link(text: string | null) {
    this.rejoin.hidden = !text
    if (text) this.rejoin.textContent = text
  }

  showScores(on: boolean) {
    this.scores.hidden = !on
  }

  downed(on: boolean) {
    this.down.hidden = !on
  }

  reviveBar(amount: number, visible: boolean) {
    this.revive.hidden = !visible
    if (!visible) return
    this.revive.innerHTML = `<span>Reviving</span><i style="transform:scaleX(${Math.max(0.04, amount)})"></i>`
  }

  push(text: string, color: string) {
    const li = document.createElement('li')
    li.textContent = text
    li.style.color = color
    this.feed.prepend(li)
    this.lines.unshift(li)
    while (this.lines.length > 5) {
      this.lines.pop()?.remove()
    }
    window.setTimeout(() => {
      li.remove()
      this.lines = this.lines.filter((line) => line !== li)
    }, 6000)
  }

  showBoard(world: WorldSnap, roster: RosterEntry[], final: boolean) {
    const names = new Map(roster.map((player) => [player.id, player.name]))
    const rows = [...world.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
    const winner = world.winner ? names.get(world.winner) ?? 'Runner' : ''
    const heading = final
      ? world.mode === 'dm'
        ? world.reason === 2
          ? 'Time'
          : 'Match'
        : 'Run over'
      : 'Scores'
    const clock = `${Math.floor(world.clock / 60)}:${String(world.clock % 60).padStart(2, '0')}`
    const sub = world.mode === 'coop'
      ? `Shared ${world.score.toLocaleString('en-US')} · wave ${String(world.wave).padStart(2, '0')}`
      : winner
        ? `${winner} takes it`
        : world.reason === 2
          ? 'Level on kills'
          : `${clock} left`
    const body = rows
      .map((player) => {
        const name = names.get(player.id) ?? 'Runner'
        const accent = ACCENTS[player.color] ?? ACCENTS[0]
        const kills = countWord(player.kills, 'kill', 'kills')
        const extra = world.mode === 'coop' ? countWord(player.revives, 'revive', 'revives') : countWord(player.deaths, 'death', 'deaths')
        return `<li><b style="color:${accent}">${escapeHtml(name)}</b><span>${kills}</span><span>${extra}</span><span>${player.damage} dmg</span></li>`
      })
      .join('')
    this.board.innerHTML = `
      <div class="net-plate">
        <p class="kicker">${world.mode === 'dm' ? 'Deathmatch' : 'Co-op'}</p>
        <h2>${heading}</h2>
        <p class="net-note">${escapeHtml(sub)}</p>
        <ol class="net-rows">${body}</ol>
        <button type="button" class="primary" id="net-board-close">${final ? 'Leave' : 'Close'}</button>
      </div>
    `
    this.board.hidden = false
    this.board.querySelector('#net-board-close')?.addEventListener('click', () => {
      this.board.hidden = true
      if (final) this.onCloseBoard()
    })
  }

  hideBoard() {
    this.board.hidden = true
  }

  clear() {
    this.feed.replaceChildren()
    this.lines = []
    this.board.hidden = true
    this.board.replaceChildren()
    this.revive.hidden = true
    this.down.hidden = true
    this.scores.hidden = true
    this.link(null)
  }
}

export function feedLine(kind: string, names: Map<number, string>, a: number, b: number, weapon = 0, enemy = 0): string {
  const left = names.get(a) ?? 'Runner'
  const right = names.get(b) ?? 'Runner'
  if (kind === 'kill') return `${left}  dropped  ${right}`
  if (kind === 'down') return `${right} is down`
  if (kind === 'revive') return `${left}  raised  ${right}`
  if (kind === 'ko') return `${left}  felled a ${KIND[enemy] ?? 'foe'}`
  void weapon
  return ''
}

export function downedFlag(flags: number) {
  return (flags & PlayerFlags.down) !== 0
}

export function deadFlag(flags: number) {
  return (flags & PlayerFlags.dead) !== 0
}

function countWord(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] ?? char)
}

export type { MatchMode }
