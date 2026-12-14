import { decodeServer, encodeInput, encodeRename, encodeStart, type ServerMsg } from '../../shared/protocol'

type Handler = (message: ServerMsg) => void

export class NetSession {
  private socket: WebSocket | null = null
  private ping: ReturnType<typeof setInterval> | null = null

  constructor(private readonly onMessage: Handler, private readonly onStatus: (status: 'open' | 'closed' | 'error', detail?: string) => void) {}

  connect(url: string) {
    this.close()
    const socket = new WebSocket(url)
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.addEventListener('open', () => {
      this.onStatus('open')
      this.ping = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping')
      }, 15000)
    })
    socket.addEventListener('message', (event) => {
      if (typeof event.data === 'string') return
      const msg = decodeServer(event.data as ArrayBuffer)
      if (msg) this.onMessage(msg)
    })
    socket.addEventListener('close', () => {
      this.onStatus('closed')
      this.stopPing()
    })
    socket.addEventListener('error', () => this.onStatus('error'))
  }

  send(bytes: Uint8Array) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(bytes)
  }

  sendInput(input: Parameters<typeof encodeInput>[0]) {
    this.send(encodeInput(input))
  }

  start() {
    this.send(encodeStart())
  }

  rename(name: string) {
    this.send(encodeRename(name))
  }

  close() {
    this.stopPing()
    this.socket?.close()
    this.socket = null
  }

  private stopPing() {
    if (this.ping === null) return
    clearInterval(this.ping)
    this.ping = null
  }
}
