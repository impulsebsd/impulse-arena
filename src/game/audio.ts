export class AudioBus {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicGain: GainNode | null = null
  private sfx: GainNode | null = null
  private noise: AudioBuffer | null = null
  private drone: OscillatorNode[] = []
  private nextNote = 0
  private step = 0
  private volume = 0.85
  private music = 0.4
  private running = false

  unlock() {
    if (!this.ctx) this.build()
    void this.ctx?.resume()
  }

  setVolume(volume: number) {
    this.volume = volume
    if (this.master) this.master.gain.value = volume
  }

  setMusic(music: number) {
    this.music = music
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(music * 0.22, this.ctx.currentTime, 0.08)
    }
  }

  setEnergy(playing: boolean) {
    this.running = playing
    if (!this.ctx || !this.musicGain) return
    const target = playing ? this.music * 0.22 : this.music * 0.1
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.12)
    if (!playing) this.nextNote = 0
  }

  update() {
    if (!this.ctx || !this.running || this.music <= 0.01 || this.volume <= 0.01) return
    const now = this.ctx.currentTime
    if (this.nextNote === 0) this.nextNote = now + 0.05
    const beat = 60 / 74 / 2
    while (this.nextNote < now + 0.28) {
      this.schedule(this.nextNote, this.step)
      this.step = (this.step + 1) % 16
      this.nextNote += beat
    }
  }

  shot(kind: 'rivet' | 'cinder' | 'lance') {
    if (kind === 'rivet') {
      this.noiseBurst(0.045, 1900, 0.7, 0.16, 'bandpass')
      this.tone(520, 180, 0.05, 'square', 0.05)
    } else if (kind === 'cinder') {
      this.noiseBurst(0.14, 420, 0.6, 0.28, 'lowpass')
      this.tone(110, 55, 0.12, 'sawtooth', 0.07)
    } else {
      this.tone(240, 920, 0.16, 'sawtooth', 0.06)
      this.tone(180, 640, 0.18, 'triangle', 0.04)
    }
  }

  reload() {
    this.tone(180, 90, 0.08, 'square', 0.03)
    this.tone(240, 140, 0.09, 'triangle', 0.03)
  }

  hit(kind: 'hit' | 'weak' | 'block') {
    if (kind === 'block') this.tone(320, 180, 0.05, 'square', 0.04)
    else if (kind === 'weak') this.tone(880, 1320, 0.07, 'square', 0.05)
    else this.tone(1400, 900, 0.035, 'square', 0.03)
  }

  hurt() {
    this.tone(150, 55, 0.22, 'sawtooth', 0.09)
    this.noiseBurst(0.12, 300, 0.8, 0.12, 'lowpass')
  }

  dash() {
    this.noiseBurst(0.12, 900, 0.5, 0.1, 'bandpass')
    this.tone(220, 80, 0.1, 'sine', 0.04)
  }

  jump() {
    this.tone(260, 420, 0.07, 'sine', 0.04)
  }

  land() {
    this.noiseBurst(0.05, 180, 0.7, 0.06, 'lowpass')
  }

  pickup(kind: 'health' | 'ammo' | 'power') {
    if (kind === 'health') this.chime([523, 659, 784], 0.07)
    else if (kind === 'ammo') this.chime([392, 523], 0.06)
    else this.chime([440, 554, 659, 880], 0.06)
  }

  wave() {
    this.chime([196, 247, 294], 0.1)
  }

  boss() {
    this.tone(98, 49, 0.4, 'sawtooth', 0.08)
    this.tone(73, 55, 0.5, 'triangle', 0.06)
  }

  die() {
    this.tone(180, 40, 0.45, 'sawtooth', 0.1)
    this.noiseBurst(0.25, 200, 0.5, 0.12, 'lowpass')
  }

  ui() {
    this.tone(660, 880, 0.04, 'square', 0.03)
  }

  private build() {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx()
    const master = ctx.createGain()
    master.gain.value = this.volume
    master.connect(ctx.destination)
    const musicGain = ctx.createGain()
    musicGain.gain.value = this.music * 0.1
    musicGain.connect(master)
    const sfx = ctx.createGain()
    sfx.gain.value = 0.9
    sfx.connect(master)
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    const droneFreqs = [73.42, 73.9, 110]
    for (const freq of droneFreqs) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.value = freq > 100 ? 0.018 : 0.03
      osc.connect(gain).connect(musicGain)
      osc.start()
      this.drone.push(osc)
    }
    this.ctx = ctx
    this.master = master
    this.musicGain = musicGain
    this.sfx = sfx
    this.noise = buffer
  }

  private tone(from: number, to: number, duration: number, type: OscillatorType, gain: number) {
    if (!this.ctx || !this.sfx) return
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const amp = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(Math.max(30, from), t)
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + duration)
    amp.gain.setValueAtTime(gain, t)
    amp.gain.exponentialRampToValueAtTime(0.001, t + duration)
    osc.connect(amp).connect(this.sfx)
    osc.start(t)
    osc.stop(t + duration + 0.02)
  }

  private noiseBurst(duration: number, freq: number, q: number, gain: number, type: BiquadFilterType) {
    if (!this.ctx || !this.sfx || !this.noise) return
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const filter = this.ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = freq
    filter.Q.value = q
    const amp = this.ctx.createGain()
    amp.gain.setValueAtTime(gain, t)
    amp.gain.exponentialRampToValueAtTime(0.001, t + duration)
    src.connect(filter).connect(amp).connect(this.sfx)
    src.start(t)
    src.stop(t + duration + 0.02)
  }

  private chime(freqs: number[], duration: number) {
    freqs.forEach((freq, index) => {
      window.setTimeout(() => this.tone(freq, freq * 1.01, duration, 'triangle', 0.04), index * 70)
    })
  }

  private schedule(time: number, step: number) {
    if (!this.ctx || !this.musicGain) return
    const bass = [73.42, 0, 73.42, 87.31, 77.78, 0, 73.42, 110, 73.42, 130.81, 116.54, 110, 98, 87.31, 77.78, 73.42]
    const freq = bass[step]
    if (freq > 0) {
      const osc = this.ctx.createOscillator()
      const amp = this.ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.value = freq
      amp.gain.setValueAtTime(0.0001, time)
      amp.gain.exponentialRampToValueAtTime(0.045, time + 0.02)
      amp.gain.exponentialRampToValueAtTime(0.0001, time + 0.22)
      osc.connect(amp).connect(this.musicGain)
      osc.start(time)
      osc.stop(time + 0.24)
    }
    if (step % 2 === 0 && this.noise) {
      const src = this.ctx.createBufferSource()
      src.buffer = this.noise
      const filter = this.ctx.createBiquadFilter()
      filter.type = 'highpass'
      filter.frequency.value = 2800
      const amp = this.ctx.createGain()
      amp.gain.setValueAtTime(0.012, time)
      amp.gain.exponentialRampToValueAtTime(0.0001, time + 0.03)
      src.connect(filter).connect(amp).connect(this.musicGain)
      src.start(time)
      src.stop(time + 0.04)
    }
  }
}
