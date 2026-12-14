export class Input {
  moveX = 0
  moveZ = 0
  lookX = 0
  lookY = 0
  fire = false
  jump = false
  dash = false
  reload = false
  swap = false
  pause = false
  wheel = 0
  slot: number | null = null
  stickX = 0
  stickY = 0
  stickActive = false
  stickOriginX = 0
  stickOriginY = 0
  stickPx = 0
  stickPy = 0
  capture = false

  private keys = new Set<string>()
  private mouseFire = false
  private fireHeld = false
  private stickId: number | null = null
  private lookId: number | null = null
  private prevButtons: boolean[] = []
  private canvas: HTMLCanvasElement
  private stickZone: HTMLElement
  private lookZone: HTMLElement

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.stickZone = document.getElementById('stick-zone') as HTMLElement
    this.lookZone = document.getElementById('look-zone') as HTMLElement
    this.bindKeys()
    this.bindMouse()
    this.bindTouch()
    this.bindButtons()
  }

  beginFrame(dt: number) {
    let mx = 0
    let mz = 0
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz += 1
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz -= 1
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1
    const stickMag = Math.hypot(this.stickX, this.stickY)
    if (stickMag > 0.14) {
      mx += this.stickX
      mz += -this.stickY
    }
    this.pollGamepad(dt, (gx, gz, lx, ly, fire, jump, dash, swap, pause) => {
      mx += gx
      mz += gz
      this.lookX += lx
      this.lookY += ly
      if (fire) this.fireHeld = true
      else if (!this.pointerFireHeld()) this.fireHeld = this.buttonFire()
      if (jump) this.jump = true
      if (dash) this.dash = true
      if (swap) this.swap = true
      if (pause) this.pause = true
    })
    const mag = Math.hypot(mx, mz)
    if (mag > 1) {
      mx /= mag
      mz /= mag
    }
    this.moveX = mx
    this.moveZ = mz
    this.fire = this.mouseFire || this.buttonFire() || this.fireHeld
  }

  endFrame() {
    this.lookX = 0
    this.lookY = 0
    this.jump = false
    this.dash = false
    this.reload = false
    this.swap = false
    this.pause = false
    this.wheel = 0
    this.slot = null
    if (!this.mouseFire && !this.buttonFire()) this.fireHeld = false
  }

  private buttonFire() {
    return document.getElementById('btn-fire')?.hasAttribute('data-held') ?? false
  }

  private pointerFireHeld() {
    return this.mouseFire || this.buttonFire()
  }

  private bindKeys() {
    const swallow = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])
    window.addEventListener('keydown', (event) => {
      this.keys.add(event.code)
      if (this.capture && swallow.has(event.code)) event.preventDefault()
      if (event.repeat) return
      if (event.code === 'Space') this.jump = true
      else if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') this.dash = true
      else if (event.code === 'KeyR') this.reload = true
      else if (event.code === 'KeyQ' || event.code === 'KeyE') this.swap = true
      else if (event.code === 'KeyP') this.pause = true
      else if (event.code === 'Escape' && !document.pointerLockElement) this.pause = true
      else if (event.code === 'Digit1') this.slot = 0
      else if (event.code === 'Digit2') this.slot = 1
      else if (event.code === 'Digit3') this.slot = 2
    })
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code)
    })
    window.addEventListener(
      'wheel',
      (event) => {
        if (!this.capture) return
        event.preventDefault()
        if (event.deltaY !== 0) this.wheel += Math.sign(event.deltaY)
      },
      { passive: false },
    )
    window.addEventListener('blur', () => {
      this.keys.clear()
      this.mouseFire = false
      this.fireHeld = false
    })
  }

  private bindMouse() {
    document.addEventListener('mousemove', (event) => {
      if (document.pointerLockElement !== this.canvas) return
      this.lookX += event.movementX
      this.lookY += event.movementY
    })
    document.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      if (document.pointerLockElement === this.canvas) this.mouseFire = true
    })
    document.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.mouseFire = false
    })
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault())
  }

  private bindTouch() {
    this.stickZone.addEventListener('pointerdown', (event) => {
      if (this.stickId !== null) return
      this.stickId = event.pointerId
      this.stickOriginX = event.clientX
      this.stickOriginY = event.clientY
      this.stickActive = true
      this.stickZone.setPointerCapture(event.pointerId)
      event.preventDefault()
    })
    this.stickZone.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.stickId) return
      let dx = event.clientX - this.stickOriginX
      let dy = event.clientY - this.stickOriginY
      const max = 68
      const mag = Math.hypot(dx, dy)
      if (mag > max) {
        dx = (dx / mag) * max
        dy = (dy / mag) * max
      }
      this.stickX = dx / max
      this.stickY = dy / max
      this.stickPx = dx
      this.stickPy = dy
    })
    const endStick = (event: PointerEvent) => {
      if (event.pointerId !== this.stickId) return
      this.stickId = null
      this.stickX = 0
      this.stickY = 0
      this.stickPx = 0
      this.stickPy = 0
      this.stickActive = false
    }
    this.stickZone.addEventListener('pointerup', endStick)
    this.stickZone.addEventListener('pointercancel', endStick)

    let lastX = 0
    let lastY = 0
    this.lookZone.addEventListener('pointerdown', (event) => {
      if ((event.target as HTMLElement).closest('button')) return
      this.lookId = event.pointerId
      lastX = event.clientX
      lastY = event.clientY
      this.lookZone.setPointerCapture(event.pointerId)
      event.preventDefault()
    })
    this.lookZone.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.lookId) return
      if (event.movementX || event.movementY) {
        this.lookX += event.movementX
        this.lookY += event.movementY
      } else {
        this.lookX += event.clientX - lastX
        this.lookY += event.clientY - lastY
      }
      lastX = event.clientX
      lastY = event.clientY
    })
    const endLook = (event: PointerEvent) => {
      if (event.pointerId === this.lookId) this.lookId = null
    }
    this.lookZone.addEventListener('pointerup', endLook)
    this.lookZone.addEventListener('pointercancel', endLook)
  }

  private bindButtons() {
    this.holdButton('btn-fire')
    this.edgeButton('btn-jump', () => {
      this.jump = true
    })
    this.edgeButton('btn-dash', () => {
      this.dash = true
    })
    this.edgeButton('btn-swap', () => {
      this.swap = true
    })
  }

  private holdButton(id: string) {
    const button = document.getElementById(id)
    if (!button) return
    const down = (event: PointerEvent) => {
      event.preventDefault()
      event.stopPropagation()
      button.setPointerCapture(event.pointerId)
      button.setAttribute('data-held', 'true')
      this.fireHeld = true
    }
    const up = (event: PointerEvent) => {
      if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId)
      button.removeAttribute('data-held')
      this.fireHeld = false
    }
    button.addEventListener('pointerdown', down)
    button.addEventListener('pointerup', up)
    button.addEventListener('pointercancel', up)
  }

  private edgeButton(id: string, onDown: () => void) {
    const button = document.getElementById(id)
    if (!button) return
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      onDown()
    })
  }

  private pollGamepad(
    dt: number,
    emit: (
      gx: number,
      gz: number,
      lx: number,
      ly: number,
      fire: boolean,
      jump: boolean,
      dash: boolean,
      swap: boolean,
      pause: boolean,
    ) => void,
  ) {
    const pads = navigator.getGamepads?.()
    if (!pads) return
    let pad: Gamepad | null = null
    for (const candidate of pads) {
      if (candidate && candidate.connected) {
        pad = candidate
        break
      }
    }
    if (!pad) return
    const dead = 0.18
    const ax = Math.abs(pad.axes[0] ?? 0) > dead ? (pad.axes[0] ?? 0) : 0
    const ay = Math.abs(pad.axes[1] ?? 0) > dead ? (pad.axes[1] ?? 0) : 0
    const lx = Math.abs(pad.axes[2] ?? 0) > dead ? (pad.axes[2] ?? 0) : 0
    const ly = Math.abs(pad.axes[3] ?? 0) > dead ? (pad.axes[3] ?? 0) : 0
    const pressed = (index: number) => Boolean(pad.buttons[index]?.pressed)
    const edge = (index: number) => pressed(index) && !this.prevButtons[index]
    const fire = pressed(7) || pressed(5) || (pad.buttons[7]?.value ?? 0) > 0.45
    emit(ax, -ay, lx * 1200 * dt, ly * 1200 * dt, fire, edge(0), edge(1), edge(5) || edge(4), edge(9))
    this.prevButtons = pad.buttons.map((button) => button.pressed)
  }
}
