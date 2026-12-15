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

type LinkState = 'idle' | 'joining' | 'open' | 'down'

export class Lobby {
  readonly root: HTMLElement
  private readonly nameInput: HTMLInputElement
  private readonly codeInput: HTMLInputElement
  private readonly linkInput: HTMLInputElement
  private readonly list: HTMLElement
  private readonly status: HTMLElement
  private readonly alert: HTMLElement
  private readonly start: HTMLButtonElement
  private readonly roomRetry: HTMLButtonElement
  private readonly formRetry: HTMLButtonElement
  private readonly roomPanel: HTMLElement
  private readonly formPanel: HTMLElement
  private readonly count: HTMLElement
  private readonly wait: HTMLElement
  private readonly reconnect: HTMLElement
  private readonly reconnectText: HTMLElement
  private readonly toastEl: HTMLElement
  private readonly note: HTMLElement
  private mode: MatchMode = 'coop'
  private map: MapId = 'crucible'
  private linkState: LinkState = 'idle'
  private host = false
  private rosterCount = 0
  private toastTimer = 0

  constructor(
    private readonly handlers: {
      onCreate: (mode: MatchMode, map: MapId, name: string) => void
      onJoin: (code: string, name: string) => void
      onQuick: (mode: MatchMode, map: MapId, name: string) => void
      onStart: () => void
      onLeave: () => void
      onRename: (name: string) => void
      onRetry: () => void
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
            <button type="button" class="net-mode selected" data-mode="coop" aria-pressed="true">Co-op</button>
            <button type="button" class="net-mode" data-mode="dm" aria-pressed="false">Deathmatch</button>
          </div>
          <div class="net-maps" role="group" aria-label="Arena"></div>
          <label class="net-field">Name
            <input id="net-name" maxlength="16" autocomplete="nickname" enterkeyhint="done" />
          </label>
          <label class="net-field">Room code
            <input id="net-code" maxlength="5" autocapitalize="characters" autocomplete="off" spellcheck="false" />
          </label>
          <p class="net-alert" id="net-alert" role="alert" hidden></p>
          <div class="net-actions">
            <button type="button" class="primary" id="net-create">Create room</button>
            <button type="button" class="ghost" id="net-join">Join</button>
            <button type="button" class="ghost" id="net-quick">Quick match</button>
            <button type="button" class="ghost" id="net-retry-form" hidden>Retry</button>
          </div>
          <p class="net-note" id="net-blurb">Two to four runners. Waves scale. Stand by a downed teammate for three seconds.</p>
        </div>
        <div id="net-room" hidden>
          <p class="net-re" id="net-re" hidden><i class="net-pulse" aria-hidden="true"></i><span id="net-re-text"></span></p>
          <p class="net-count" id="net-count"></p>
          <p class="net-code" id="net-code-out"></p>
          <p class="net-wait" id="net-wait" hidden><i class="net-pulse" aria-hidden="true"></i><span>Waiting for players…</span></p>
          <div class="net-share">
            <button type="button" class="primary" id="net-copy-code">Copy code</button>
            <button type="button" id="net-share">Share link</button>
          </div>
          <label class="net-field">Share link
            <input id="net-link" readonly />
          </label>
          <div class="net-actions">
            <button type="button" class="primary" id="net-start">Start match</button>
            <button type="button" class="ghost" id="net-retry" hidden>Retry</button>
            <button type="button" class="ghost" id="net-leave">Leave</button>
          </div>
          <p class="kicker">Runners</p>
          <ul id="net-players"></ul>
          <p class="net-note" id="net-status"></p>
        </div>
      </div>
      <p class="net-toast" id="net-toast" hidden></p>
    `
    document.body.append(this.root)
    this.note = document.createElement('p')
    this.note.id = 'online-note'
    this.note.className = 'online-note'
    this.note.hidden = true
    document.querySelector('#title .menu')?.prepend(this.note)
    this.nameInput = this.root.querySelector('#net-name') as HTMLInputElement
    this.codeInput = this.root.querySelector('#net-code') as HTMLInputElement
    this.linkInput = this.root.querySelector('#net-link') as HTMLInputElement
    this.list = this.root.querySelector('#net-players') as HTMLElement
    this.status = this.root.querySelector('#net-status') as HTMLElement
    this.alert = this.root.querySelector('#net-alert') as HTMLElement
    this.start = this.root.querySelector('#net-start') as HTMLButtonElement
    this.roomRetry = this.root.querySelector('#net-retry') as HTMLButtonElement
    this.formRetry = this.root.querySelector('#net-retry-form') as HTMLButtonElement
    this.roomPanel = this.root.querySelector('#net-room') as HTMLElement
    this.formPanel = this.root.querySelector('#net-form') as HTMLElement
    this.count = this.root.querySelector('#net-count') as HTMLElement
    this.wait = this.root.querySelector('#net-wait') as HTMLElement
    this.reconnect = this.root.querySelector('#net-re') as HTMLElement
    this.reconnectText = this.root.querySelector('#net-re-text') as HTMLElement
    this.toastEl = this.root.querySelector('#net-toast') as HTMLElement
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
      this.clearAlert()
      this.handlers.onCreate(this.mode, this.map, this.name())
    })
    this.root.querySelector('#net-join')?.addEventListener('click', () => {
      saveName(this.name())
      this.clearAlert()
      this.handlers.onJoin(this.codeInput.value, this.name())
    })
    this.root.querySelector('#net-quick')?.addEventListener('click', () => {
      saveName(this.name())
      this.clearAlert()
      this.handlers.onQuick(this.mode, this.map, this.name())
    })
    this.root.querySelector('#net-copy-code')?.addEventListener('click', () => void this.copyCode())
    this.root.querySelector('#net-share')?.addEventListener('click', () => void this.share())
    this.start.addEventListener('click', () => this.handlers.onStart())
    this.roomRetry.addEventListener('click', () => this.handlers.onRetry())
    this.formRetry.addEventListener('click', () => this.handlers.onRetry())
    this.root.querySelector('#net-leave')?.addEventListener('click', () => this.handlers.onLeave())
    this.root.querySelectorAll<HTMLButtonElement>('.net-mode').forEach((button) => {
      button.addEventListener('click', () => this.setMode(button.dataset.mode === 'dm' ? 'dm' : 'coop'))
    })
    document.getElementById('btn-coop')?.addEventListener('click', () => this.open('coop'))
    document.getElementById('btn-dm')?.addEventListener('click', () => this.open('dm'))
    this.setMap(this.map)
  }

  open(mode: MatchMode, map?: MapId) {
    this.setMode(mode)
    if (map) this.setMap(map)
    this.clearAlert()
    this.note.hidden = true
    this.showForm()
    this.root.hidden = false
    this.focusName()
  }

  openCode(code: string, map?: MapId) {
    this.open('coop', map)
    this.codeInput.value = code.toUpperCase()
    this.focusName()
    const saved = loadName().trim()
    if (saved) this.handlers.onJoin(code.toUpperCase(), saved)
  }

  close() {
    this.root.hidden = true
    this.showForm()
    this.linkState = 'idle'
  }

  home(message: string) {
    this.close()
    this.note.hidden = false
    this.note.textContent = message
  }

  showRoom(code: string, link: string, roster: RosterEntry[], selfId: number, host: boolean) {
    this.clearAlert()
    this.formPanel.hidden = true
    this.roomPanel.hidden = false
    this.host = host
    this.rosterCount = roster.length
    const codeOut = this.root.querySelector('#net-code-out') as HTMLElement
    codeOut.textContent = code
    this.linkInput.value = link
    this.start.hidden = !host
    this.count.textContent = `${roster.length} of ${this.cap()}`
    this.list.replaceChildren()
    for (const player of roster) {
      const li = document.createElement('li')
      li.textContent = player.host ? `${player.name}  ·  host` : player.name
      if (player.id === selfId) li.dataset.self = 'true'
      this.list.append(li)
    }
    const title = this.root.querySelector('#net-title') as HTMLElement
    title.textContent = this.mode === 'dm' ? 'Deathmatch' : 'Co-op'
    this.paintLink()
  }

  setLink(state: LinkState, notice = '') {
    this.linkState = state
    if (notice) this.reconnectText.textContent = notice
    this.paintLink()
  }

  formError(text: string, retry: boolean) {
    this.showForm()
    this.root.hidden = false
    this.alert.hidden = false
    this.alert.textContent = text
    this.formRetry.hidden = !retry
  }

  setStatus(text: string) {
    this.status.textContent = text
  }

  inRoom() {
    return !this.roomPanel.hidden && !this.root.hidden
  }

  name() {
    return this.nameInput.value.trim() || 'Runner'
  }

  useMode(mode: MatchMode) {
    this.setMode(mode)
  }

  private cap() {
    return this.mode === 'dm' ? 8 : 4
  }

  private paintLink() {
    const down = this.linkState === 'down'
    const open = this.linkState === 'open'
    this.reconnect.hidden = !down
    this.roomRetry.hidden = !down
    if (!this.start.hidden) {
      this.start.disabled = !open
      this.start.textContent = open ? 'Start match' : 'Connection lost'
    }
    const alone = this.rosterCount < 2
    this.wait.hidden = !open || !alone
    if (down) {
      this.status.textContent = this.reconnectText.textContent || 'Reconnecting…'
      return
    }
    if (this.linkState === 'joining') {
      this.status.textContent = 'Joining…'
      return
    }
    if (!open) return
    const need = this.mode === 'dm' ? 'two to eight' : 'two to four'
    this.status.textContent = alone
      ? 'Waiting for players…'
      : this.host
        ? `Start when you have ${need}.`
        : 'Waiting for the host.'
  }

  private showForm() {
    this.formPanel.hidden = false
    this.roomPanel.hidden = true
    this.linkState = 'idle'
  }

  private clearAlert() {
    this.alert.hidden = true
    this.alert.textContent = ''
    this.formRetry.hidden = true
  }

  private focusName() {
    this.nameInput.focus()
    requestAnimationFrame(() => {
      if (document.activeElement !== this.nameInput) this.nameInput.focus()
    })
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
    if (!this.roomPanel.hidden) this.count.textContent = `${this.rosterCount} of ${this.cap()}`
  }

  private setMap(map: MapId) {
    this.map = map
    this.root.querySelectorAll<HTMLButtonElement>('.net-map').forEach((button) => {
      const on = button.dataset.map === map
      button.classList.toggle('selected', on)
      button.setAttribute('aria-pressed', on ? 'true' : 'false')
    })
  }

  private async copyCode() {
    const code = (this.root.querySelector('#net-code-out') as HTMLElement).textContent?.trim() ?? ''
    if (!code) {
      this.toast('No code to copy.')
      return
    }
    const ok = await writeClipboard(code)
    if (ok) this.toast('Code copied.')
    else this.toast('Could not copy the code.')
  }

  private async share() {
    const url = this.linkInput.value
    const code = (this.root.querySelector('#net-code-out') as HTMLElement).textContent?.trim() ?? ''
    if (!url) {
      this.toast('No link to share.')
      return
    }
    const touch = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches
    if (touch && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Impulse Arena', text: code ? `Room ${code}` : 'Impulse Arena', url })
        this.toast('Link shared.')
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    const ok = await writeClipboard(url)
    if (ok) this.toast('Link copied.')
    else {
      this.linkInput.focus()
      this.linkInput.select()
      this.toast('Select the link and copy it.')
    }
  }

  private toast(text: string) {
    window.clearTimeout(this.toastTimer)
    this.toastEl.textContent = text
    this.toastEl.hidden = false
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true
    }, 2200)
  }
}

async function writeClipboard(value: string) {
  try {
    if (!navigator.clipboard?.writeText) return false
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    return false
  }
}
