import { decodeServer, encodeInput, encodeRename, encodeStart, type ServerMsg } from '../../shared/protocol'

type Handler = (message: ServerMsg) => void
type Status = 'open' | 'closed' | 'error' | 'reconnecting'
type StatusHandler = (status: Status, detail?: string) => void

export class NetSession {
  private socket: WebSocket | null = null
  private ping: ReturnType<typeof setInterval> | null = null
  private url = ''
  private want = false
  private opened = false
  private attempt = 0
  private generation = 0
  private held = false
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly onMessage: Handler,
    private readonly onStatus: StatusHandler,
    private readonly stillThere: () => Promise<boolean>,
  ) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.nudge()
    })
    window.addEventListener('pageshow', () => this.nudge())
  }

  get isOpen() {
    return this.socket?.readyState === WebSocket.OPEN
  }

  connect(url: string) {
    this.url = url
    this.want = true
    this.opened = false
    this.attempt = 0
    this.openNow()
  }

  /** Update the address used the next time the socket has to come back. */
  retarget(url: string) {
    this.url = url
  }

  kick() {
    if (!this.want || !this.url) return
    this.attempt = 0
    this.openNow()
  }

  /** Keep the reconnecting state on screen until released. */
  hold(on: boolean) {
    this.held = on
    if (!on && this.want) this.kick()
  }

  /** Close the live socket and keep the room, the way a phone does in the background. */
  simulateDrop() {
    const socket = this.socket
    if (!socket || socket.readyState === WebSocket.CLOSED) return false
    socket.close()
    return true
  }

  send(bytes: Uint8Array) {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) return false
    try {
      socket.send(bytes)
      return true
    } catch {
      return false
    }
  }

  sendInput(input: Parameters<typeof encodeInput>[0]) {
    return this.send(encodeInput(input))
  }

  start() {
    return this.send(encodeStart())
  }

  rename(name: string) {
    return this.send(encodeRename(name))
  }

  close() {
    this.want = false
    this.url = ''
    this.opened = false
    this.clearTimer()
    this.generation += 1
    this.stopPing()
    const socket = this.socket
    this.socket = null
    socket?.close()
  }

  private nudge() {
    if (!this.want || !this.url) return
    if (this.socket?.readyState === WebSocket.OPEN) return
    this.attempt = 0
    this.openNow()
  }

  private openNow() {
    if (!this.want || !this.url) return
    this.clearTimer()
    const generation = ++this.generation
    this.stopPing()
    const previous = this.socket
    this.socket = null
    if (previous && previous.readyState < WebSocket.CLOSING) previous.close()
    const socket = new WebSocket(this.url)
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.addEventListener('open', () => {
      if (generation !== this.generation) return
      this.attempt = 0
      this.opened = true
      this.onStatus('open')
      this.ping = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping')
      }, 15000)
    })
    socket.addEventListener('message', (event) => {
      if (generation !== this.generation) return
      if (typeof event.data === 'string') return
      const message = decodeServer(event.data as ArrayBuffer)
      if (message) this.onMessage(message)
    })
    socket.addEventListener('close', () => {
      if (generation !== this.generation) return
      this.stopPing()
      if (this.socket === socket) this.socket = null
      if (!this.want) {
        this.onStatus('closed')
        return
      }
      this.onStatus(this.opened ? 'reconnecting' : 'error')
      this.schedule()
    })
  }

  private schedule() {
    this.clearTimer()
    const delay = Math.min(3000, 600 * 2 ** Math.min(this.attempt, 3))
    this.attempt += 1
    this.timer = setTimeout(() => void this.reopen(), delay)
  }

  private async reopen() {
    if (!this.want) return
    if (this.held) {
      this.timer = setTimeout(() => void this.reopen(), 200)
      return
    }
    const ok = await this.stillThere()
    if (!this.want) return
    if (!ok) {
      this.want = false
      this.url = ''
      this.onStatus('closed', 'missing')
      return
    }
    this.openNow()
  }

  private clearTimer() {
    if (this.timer === null) return
    clearTimeout(this.timer)
    this.timer = null
  }

  private stopPing() {
    if (this.ping === null) return
    clearInterval(this.ping)
    this.ping = null
  }
}
