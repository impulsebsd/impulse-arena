import type { MapId } from '../game/types'
import { MAP_LIST } from '../game/types'
import type { MatchMode, RosterEntry } from '../../shared/protocol'
import './net.css'

const NAME_KEY = 'impulse-arena-name'

export function loadName(): string {
  return localStorage.getItem(NAME_KEY) || ''
}

export function saveName(name: string) {
  localStorage.setItem(NAME_KEY, name.slice(0, 16))
}

export class Lobby {
  readonly root: HTMLElement
  private readonly nameInput: HTMLInputElement
  private readonly codeInput: HTMLInputElement
  private readonly linkInput: HTMLInputElement
  private readonly list: HTMLElement
  private readonly status: HTMLElement
  private readonly start: HTMLButtonElement
  private readonly roomPanel: HTMLElement
  private readonly formPanel: HTMLElement
  private mode: MatchMode = 'coop'
  private map: MapId = 'crucible'

  constructor(
    private readonly handlers: {
      onCreate: (mode: MatchMode, map: MapId, name: string) => void
      onJoin: (code: string, name: string) => void
      onQuick: (mode: MatchMode, map: MapId, name: string) => void
      onStart: () => void
      onLeave: () => void
      onRename: (name: string) => void
    },
  ) {
    this.root = document.createElement('section')
    this.root.id = 'net-lobby'
    this.root.hidden = true
    this.root.innerHTML = `
      <div class="net-plate">
        <div class="net-head">
          <p class="kicker" id="net-kicker">Together</p>
          <h2 id="net-title">Co-op</h2>
          <button type="button" class="ghost" id="net-back">Back</button>
        </div>
        <div id="net-form">
          <div class="net-modes" role="group" aria-label="Mode">
            <button type="button" class="net-mode selected" data-mode="coop">Co-op</button>
            <button type="button" class="net-mode" data-mode="dm">Deathmatch</button>
          </div>
          <div class="net-maps" role="group" aria-label="Arena"></div>
          <label class="net-field">Name
            <input id="net-name" maxlength="16" autocomplete="nickname" enterkeyhint="done" />
          </label>
          <label class="net-field">Room code
            <input id="net-code" maxlength="5" autocapitalize="characters" autocomplete="off" spellcheck="false" />
          </label>
          <div class="net-actions">
            <button type="button" class="primary" id="net-create">Create room</button>
            <button type="button" class="ghost" id="net-join">Join</button>
            <button type="button" class="ghost" id="net-quick">Quick match</button>
          </div>
          <p class="net-note" id="net-blurb">Two to four runners. Waves scale. Stand by a downed teammate for three seconds.</p>
        </div>
        <div id="net-room" hidden>
          <p class="net-code" id="net-code-out"></p>
          <label class="net-field">Share link
            <input id="net-link" readonly />
          </label>
          <div class="net-actions">
            <button type="button" class="ghost" id="net-copy">Copy link</button>
            <button type="button" class="primary" id="net-start">Start match</button>
            <button type="button" class="ghost" id="net-leave">Leave</button>
          </div>
          <p class="kicker">Runners</p>
          <ul id="net-players"></ul>
          <p class="net-note" id="net-status"></p>
        </div>
      </div>
    `
    document.body.append(this.root)
    this.nameInput = this.root.querySelector('#net-name') as HTMLInputElement
    this.codeInput = this.root.querySelector('#net-code') as HTMLInputElement
    this.linkInput = this.root.querySelector('#net-link') as HTMLInputElement
    this.list = this.root.querySelector('#net-players') as HTMLElement
    this.status = this.root.querySelector('#net-status') as HTMLElement
    this.start = this.root.querySelector('#net-start') as HTMLButtonElement
    this.roomPanel = this.root.querySelector('#net-room') as HTMLElement
    this.formPanel = this.root.querySelector('#net-form') as HTMLElement
    const maps = this.root.querySelector('.net-maps') as HTMLElement
    for (const info of MAP_LIST) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'net-map'
      button.dataset.map = info.id
      button.innerHTML = `<strong>${info.name}</strong><small>${info.blurb}</small>`
      button.addEventListener('click', () => this.setMap(info.id))
      maps.append(button)
    }
    this.nameInput.value = loadName()
    this.nameInput.addEventListener('change', () => {
      saveName(this.nameInput.value)
      this.handlers.onRename(this.nameInput.value)
    })
    this.root.querySelector('#net-back')?.addEventListener('click', () => this.handlers.onLeave())
    this.root.querySelector('#net-create')?.addEventListener('click', () => {
      saveName(this.name())
      this.handlers.onCreate(this.mode, this.map, this.name())
    })
    this.root.querySelector('#net-join')?.addEventListener('click', () => {
      saveName(this.name())
      this.handlers.onJoin(this.codeInput.value, this.name())
    })
    this.root.querySelector('#net-quick')?.addEventListener('click', () => {
      saveName(this.name())
      this.handlers.onQuick(this.mode, this.map, this.name())
    })
    this.root.querySelector('#net-copy')?.addEventListener('click', () => this.copy())
    this.start.addEventListener('click', () => this.handlers.onStart())
    this.root.querySelector('#net-leave')?.addEventListener('click', () => this.handlers.onLeave())
    this.root.querySelectorAll<HTMLButtonElement>('.net-mode').forEach((button) => {
      button.addEventListener('click', () => this.setMode(button.dataset.mode === 'dm' ? 'dm' : 'coop'))
    })
    document.getElementById('btn-coop')?.addEventListener('click', () => this.open('coop'))
    document.getElementById('btn-dm')?.addEventListener('click', () => this.open('dm'))
  }

  open(mode: MatchMode, map?: MapId) {
    this.setMode(mode)
    if (map) this.setMap(map)
    this.showForm()
    this.root.hidden = false
    this.nameInput.focus()
  }

  openCode(code: string, map?: MapId) {
    this.open('coop', map)
    this.codeInput.value = code.toUpperCase()
  }

  close() {
    this.root.hidden = true
    this.showForm()
  }

  showRoom(code: string, link: string, roster: RosterEntry[], selfId: number, host: boolean) {
    this.formPanel.hidden = true
    this.roomPanel.hidden = false
    const codeOut = this.root.querySelector('#net-code-out') as HTMLElement
    codeOut.textContent = code
    this.linkInput.value = link
    this.start.hidden = !host
    this.list.replaceChildren()
    for (const player of roster) {
      const li = document.createElement('li')
      li.textContent = player.host ? `${player.name}  ·  host` : player.name
      if (player.id === selfId) li.dataset.self = 'true'
      this.list.append(li)
    }
    const need = this.mode === 'dm' ? 'two to eight' : 'two to four'
    this.status.textContent = host ? `Start when you have ${need}.` : 'Waiting for the host.'
    const title = this.root.querySelector('#net-title') as HTMLElement
    title.textContent = this.mode === 'dm' ? 'Deathmatch' : 'Co-op'
  }

  setStatus(text: string) {
    this.status.textContent = text
    const blurb = this.root.querySelector('#net-blurb') as HTMLElement
    if (!this.formPanel.hidden) blurb.textContent = text
  }

  name() {
    return this.nameInput.value.trim() || 'Runner'
  }

  private showForm() {
    this.formPanel.hidden = false
    this.roomPanel.hidden = true
  }

  private setMode(mode: MatchMode) {
    this.mode = mode
    const title = this.root.querySelector('#net-title') as HTMLElement
    const kicker = this.root.querySelector('#net-kicker') as HTMLElement
    title.textContent = mode === 'dm' ? 'Deathmatch' : 'Co-op'
    kicker.textContent = mode === 'dm' ? 'First to 15' : 'Together'
    this.root.querySelectorAll<HTMLButtonElement>('.net-mode').forEach((button) => {
      const on = button.dataset.mode === mode
      button.classList.toggle('selected', on)
      button.setAttribute('aria-pressed', on ? 'true' : 'false')
    })
    const blurb = this.root.querySelector('#net-blurb') as HTMLElement
    blurb.textContent = mode === 'dm'
      ? 'Two to eight runners. Eight minutes, or first to 15. You come back on a far spawn.'
      : 'Two to four runners. Waves scale. Stand by a downed teammate for three seconds.'
  }

  private setMap(map: MapId) {
    this.map = map
    this.root.querySelectorAll<HTMLButtonElement>('.net-map').forEach((button) => {
      const on = button.dataset.map === map
      button.classList.toggle('selected', on)
      button.setAttribute('aria-pressed', on ? 'true' : 'false')
    })
  }

  private async copy() {
    const value = this.linkInput.value
    try {
      await navigator.clipboard.writeText(value)
      this.status.textContent = 'Link copied.'
    } catch {
      this.linkInput.focus()
      this.linkInput.select()
      this.status.textContent = 'Select the link and copy it.'
    }
  }
}
