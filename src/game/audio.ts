/** Everything you hear is synthesised at runtime — no audio assets ship. */

import { STATIONS } from './defs'

type Ctx = AudioContext

let ctx: Ctx | null = null
let master: GainNode | null = null
let musicBus: GainNode | null = null
let sfxBus: GainNode | null = null
let compressor: DynamicsCompressorNode | null = null
let noiseBuf: AudioBuffer | null = null
let started = false

let volMaster = 0.8
let volMusic = 0.55
let volSfx = 0.85

export function initAudio() {
  if (started) return
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    ctx = new AC()
    compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -14
    compressor.ratio.value = 8
    compressor.attack.value = 0.004
    compressor.release.value = 0.22

    master = ctx.createGain()
    master.gain.value = volMaster
    musicBus = ctx.createGain()
    musicBus.gain.value = volMusic
    sfxBus = ctx.createGain()
    sfxBus.gain.value = volSfx

    musicBus.connect(compressor)
    sfxBus.connect(compressor)
    compressor.connect(master)
    master.connect(ctx.destination)

    const len = ctx.sampleRate * 2
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = noiseBuf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1

    started = true
  } catch {
    ctx = null
  }
}

export function resumeAudio() {
  if (ctx && ctx.state === 'suspended') void ctx.resume()
}

export function setVolumes(m: number, music: number, s: number) {
  volMaster = m
  volMusic = music
  volSfx = s
  if (master) master.gain.value = m
  if (musicBus) musicBus.gain.value = music
  if (sfxBus) sfxBus.gain.value = s
}

const now = () => (ctx ? ctx.currentTime : 0)

function noise(dest: AudioNode, t: number, dur: number, gain: number, filterType: BiquadFilterType, freq: number, q = 1) {
  if (!ctx || !noiseBuf) return
  const src = ctx.createBufferSource()
  src.buffer = noiseBuf
  src.loop = true
  const f = ctx.createBiquadFilter()
  f.type = filterType
  f.frequency.value = freq
  f.Q.value = q
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, t)
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur)
  src.connect(f)
  f.connect(g)
  g.connect(dest)
  src.start(t)
  src.stop(t + dur + 0.02)
}

function tone(
  dest: AudioNode, t: number, freq: number, endFreq: number, dur: number, gain: number,
  type: OscillatorType = 'sine', filterFreq = 0,
) {
  if (!ctx) return
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (endFreq !== freq) o.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.012, dur * 0.2))
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  let tail: AudioNode = o
  if (filterFreq > 0) {
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = filterFreq
    o.connect(f)
    tail = f
  }
  tail.connect(g)
  g.connect(dest)
  o.start(t)
  o.stop(t + dur + 0.03)
}

/** Distance attenuation for world-space one-shots. */
const atten = (d: number, falloff = 60) => Math.max(0, 1 - d / falloff) ** 1.6

export const sfx = {
  gunshot(weapon: number) {
    if (!ctx || !sfxBus) return
    const t = now()
    const heavy = weapon === 4 || weapon === 6 || weapon === 8
    const light = weapon === 3 || weapon === 7
    noise(sfxBus, t, heavy ? 0.34 : 0.16, heavy ? 0.85 : light ? 0.3 : 0.5, 'bandpass', heavy ? 900 : 2100, 0.9)
    noise(sfxBus, t, 0.06, 0.5, 'highpass', 3800)
    tone(sfxBus, t, heavy ? 180 : 320, 45, heavy ? 0.28 : 0.12, heavy ? 0.6 : 0.3, 'square', 1800)
  },
  explosion(dist: number) {
    if (!ctx || !sfxBus) return
    const t = now() + Math.min(0.5, dist / 340)
    const a = atten(dist, 220)
    if (a <= 0.01) return
    noise(sfxBus, t, 1.6, 0.95 * a, 'lowpass', 620, 0.7)
    noise(sfxBus, t, 0.25, 0.6 * a, 'highpass', 1400)
    tone(sfxBus, t, 90, 24, 1.1, 0.85 * a, 'sine')
    tone(sfxBus, t + 0.02, 240, 40, 0.5, 0.4 * a, 'sawtooth', 900)
  },
  punch(connected: boolean) {
    if (!ctx || !sfxBus) return
    const t = now()
    noise(sfxBus, t, connected ? 0.14 : 0.08, connected ? 0.5 : 0.16, 'lowpass', connected ? 700 : 2200)
    if (connected) tone(sfxBus, t, 150, 60, 0.14, 0.35, 'sine')
  },
  reload() {
    if (!ctx || !sfxBus) return
    const t = now()
    noise(sfxBus, t, 0.05, 0.22, 'bandpass', 2600, 3)
    noise(sfxBus, t + 0.16, 0.06, 0.26, 'bandpass', 1800, 3)
    noise(sfxBus, t + 0.42, 0.05, 0.3, 'bandpass', 3200, 4)
  },
  dryFire() {
    if (!ctx || !sfxBus) return
    noise(sfxBus, now(), 0.04, 0.2, 'bandpass', 3400, 6)
  },
  pickup(kind = 0) {
    if (!ctx || !sfxBus) return
    const t = now()
    const base = kind === 1 ? 620 : 480
    tone(sfxBus, t, base, base, 0.08, 0.22, 'triangle')
    tone(sfxBus, t + 0.07, base * 1.5, base * 1.5, 0.12, 0.22, 'triangle')
    tone(sfxBus, t + 0.14, base * 2, base * 2, 0.18, 0.18, 'triangle')
  },
  cash() {
    if (!ctx || !sfxBus) return
    const t = now()
    for (let i = 0; i < 5; i++) tone(sfxBus, t + i * 0.045, 900 + i * 260, 900 + i * 260, 0.1, 0.1, 'square')
  },
  uiClick() {
    if (!ctx || !sfxBus) return
    tone(sfxBus, now(), 780, 640, 0.06, 0.12, 'square')
  },
  uiMove() {
    if (!ctx || !sfxBus) return
    tone(sfxBus, now(), 420, 420, 0.04, 0.07, 'square')
  },
  alarm() {
    if (!ctx || !sfxBus) return
    const t = now()
    for (let i = 0; i < 3; i++) tone(sfxBus, t + i * 0.24, 880, 660, 0.2, 0.16, 'sawtooth', 2400)
  },
  crash(force: number) {
    if (!ctx || !sfxBus) return
    const a = Math.min(1, force / 22)
    noise(sfxBus, now(), 0.28, 0.55 * a, 'bandpass', 420 + Math.random() * 500, 0.8)
    tone(sfxBus, now(), 120, 50, 0.22, 0.3 * a, 'square', 800)
  },
  horn() {
    if (!ctx || !sfxBus) return
    const t = now()
    tone(sfxBus, t, 420, 420, 0.32, 0.18, 'square', 2200)
    tone(sfxBus, t, 315, 315, 0.32, 0.14, 'square', 2200)
  },
  footstep(hard: boolean) {
    if (!ctx || !sfxBus) return
    noise(sfxBus, now(), 0.06, hard ? 0.12 : 0.06, 'bandpass', 240 + Math.random() * 260, 1.4)
  },
  splash() {
    if (!ctx || !sfxBus) return
    noise(sfxBus, now(), 0.5, 0.35, 'bandpass', 1200, 0.6)
  },
  wanted(level: number) {
    if (!ctx || !sfxBus) return
    const t = now()
    for (let i = 0; i < level; i++) tone(sfxBus, t + i * 0.11, 520 + i * 90, 520 + i * 90, 0.16, 0.14, 'square')
  },
}

/* ------------------------------------------------------------ engine loop */

interface EngineVoice {
  osc: OscillatorNode
  sub: OscillatorNode
  gain: GainNode
  filter: BiquadFilterNode
  noiseGain: GainNode
}

let engine: EngineVoice | null = null
let sirenOsc: { osc: OscillatorNode; gain: GainNode } | null = null

export function engineStart() {
  if (!ctx || !sfxBus || engine) return
  const osc = ctx.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.value = 60
  const sub = ctx.createOscillator()
  sub.type = 'square'
  sub.frequency.value = 30
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 700
  filter.Q.value = 3
  const gain = ctx.createGain()
  gain.gain.value = 0
  const noiseGain = ctx.createGain()
  noiseGain.gain.value = 0
  if (noiseBuf) {
    const n = ctx.createBufferSource()
    n.buffer = noiseBuf
    n.loop = true
    const nf = ctx.createBiquadFilter()
    nf.type = 'bandpass'
    nf.frequency.value = 900
    n.connect(nf)
    nf.connect(noiseGain)
    noiseGain.connect(gain)
    n.start()
  }
  osc.connect(filter)
  sub.connect(filter)
  filter.connect(gain)
  gain.connect(sfxBus)
  osc.start()
  sub.start()
  engine = { osc, sub, gain, filter, noiseGain }
}

export function engineStop() {
  if (!engine || !ctx) return
  const t = now()
  engine.gain.gain.cancelScheduledValues(t)
  engine.gain.gain.setValueAtTime(engine.gain.gain.value, t)
  engine.gain.gain.linearRampToValueAtTime(0, t + 0.18)
  const e = engine
  engine = null
  setTimeout(() => {
    try {
      e.osc.stop()
      e.sub.stop()
    } catch {
      /* already stopped */
    }
  }, 300)
}

/** rpm01 = 0..1 engine speed, load = throttle, cls tweaks the timbre. */
export function engineUpdate(rpm01: number, load: number, heavy: boolean) {
  if (!engine || !ctx) return
  const t = now()
  const base = heavy ? 26 : 42
  const f = base + rpm01 * (heavy ? 120 : 250)
  engine.osc.frequency.setTargetAtTime(f, t, 0.06)
  engine.sub.frequency.setTargetAtTime(f * 0.5, t, 0.06)
  engine.filter.frequency.setTargetAtTime(400 + rpm01 * 2600 + load * 900, t, 0.08)
  engine.gain.gain.setTargetAtTime(0.1 + rpm01 * 0.12 + load * 0.05, t, 0.1)
  engine.noiseGain.gain.setTargetAtTime(0.04 + rpm01 * 0.1, t, 0.1)
}

export function sirenSet(on: boolean) {
  if (!ctx || !sfxBus) return
  if (on && !sirenOsc) {
    const osc = ctx.createOscillator()
    osc.type = 'square'
    const gain = ctx.createGain()
    gain.gain.value = 0.06
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = 2200
    osc.connect(f)
    f.connect(gain)
    gain.connect(sfxBus)
    osc.start()
    sirenOsc = { osc, gain }
  } else if (!on && sirenOsc) {
    const s = sirenOsc
    sirenOsc = null
    s.gain.gain.setTargetAtTime(0, now(), 0.05)
    setTimeout(() => {
      try {
        s.osc.stop()
      } catch {
        /* already stopped */
      }
    }, 200)
  }
}

export function sirenUpdate(phase: number, proximity: number) {
  if (!sirenOsc || !ctx) return
  const wail = Math.sin(phase * 2.4) * 0.5 + 0.5
  sirenOsc.osc.frequency.setTargetAtTime(560 + wail * 480, now(), 0.02)
  sirenOsc.gain.gain.setTargetAtTime(0.02 + proximity * 0.09, now(), 0.1)
}

/* ------------------------------------------------------------------ radio */

const SCALES: Record<string, number[]> = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
}

const PROGRESSIONS: Record<string, number[][]> = {
  synth: [[0, 0, 0, 0], [5, 5, 5, 5], [3, 3, 3, 3], [7, 7, 7, 7]],
  latin: [[0, 0, 5, 5], [3, 3, 7, 7], [0, 0, 5, 5], [7, 7, 7, 7]],
  trap: [[0, 0, 0, 0], [3, 3, 3, 3], [5, 5, 5, 5], [3, 3, 3, 3]],
  rock: [[0, 0, 0, 0], [7, 7, 7, 7], [5, 5, 5, 5], [3, 3, 3, 3]],
  ambient: [[0, 0, 0, 0], [5, 5, 5, 5], [0, 0, 0, 0], [3, 3, 3, 3]],
  talk: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12)

let station = 1
let step = 0
let nextStepTime = 0
let bar = 0
let trackSeed = 1
let onTrackChange: ((label: string) => void) | null = null

const TRACK_NAMES: Record<string, string[]> = {
  synth: ['Midnight Chrome', 'Coastal Static', 'Neon Rain', 'Palm Drive', 'Afterglow'],
  latin: ['Fuego Lento', 'Costa Azul', 'Ritmo del Puerto', 'Salsa Nocturna'],
  trap: ['Blvd Pressure', 'Low Beam', 'Gold Teeth', 'Static Trap'],
  rock: ['Rust Belt', 'Six Cylinder', 'Bad Alternator', 'Overdrive'],
  ambient: ['Deep Current', 'Tidal Drift', 'Harbour Lights'],
  talk: ['The Evening Bulletin', 'Callers Hour', 'Traffic & Weather'],
}

export function setStation(i: number) {
  station = ((i % STATIONS.length) + STATIONS.length) % STATIONS.length
  trackSeed = (Math.random() * 1e6) | 0
  bar = 0
  step = 0
  nextStepTime = now() + 0.05
  const st = STATIONS[station]
  const names = TRACK_NAMES[st.style] ?? ['—']
  onTrackChange?.(station === 0 ? '' : names[trackSeed % names.length])
}

export const getStation = () => station
export const setTrackListener = (fn: (label: string) => void) => {
  onTrackChange = fn
}

function scheduleStep(st: (typeof STATIONS)[number], t: number, s: number) {
  if (!ctx || !musicBus) return
  const style = st.style
  const scale = SCALES[style === 'latin' ? 'dorian' : style === 'rock' ? 'minor' : style === 'trap' ? 'phrygian' : 'minor']
  const prog = PROGRESSIONS[style]
  const chordRoot = prog[bar % prog.length][((s / 4) | 0) % 4]
  const root = 36 + chordRoot
  const rnd = (n: number) => {
    const v = Math.sin((trackSeed + n * 12.9898 + bar * 3.71) * 43758.5453)
    return v - Math.floor(v)
  }

  if (style === 'talk') {
    if (s === 0 && bar % 2 === 0) {
      noise(musicBus, t, 0.5 + rnd(s) * 0.7, 0.05, 'bandpass', 700 + rnd(s + 3) * 900, 4)
    }
    if (s % 8 === 0) tone(musicBus, t, 120, 118, 0.4, 0.012, 'sine')
    return
  }

  // ---- drums
  const kickOn = style === 'trap' ? s % 8 === 0 || s === 6 || s === 11 : s % 4 === 0
  const snareOn = style === 'ambient' ? false : s % 8 === 4
  const hatOn = style === 'ambient' ? s % 8 === 0 : style === 'trap' ? true : s % 2 === 0
  if (kickOn) {
    tone(musicBus, t, style === 'trap' ? 62 : 90, 34, style === 'trap' ? 0.5 : 0.22, 0.5, 'sine')
  }
  if (snareOn) {
    noise(musicBus, t, 0.16, 0.28, 'bandpass', 1900, 0.8)
    tone(musicBus, t, 220, 160, 0.09, 0.14, 'triangle')
  }
  if (hatOn && rnd(s + 40) > (style === 'trap' ? 0.25 : 0.12)) {
    noise(musicBus, t, style === 'trap' ? 0.03 : 0.05, 0.09, 'highpass', 8200)
  }
  if (style === 'latin' && (s === 3 || s === 6 || s === 10 || s === 14)) {
    noise(musicBus, t, 0.08, 0.14, 'bandpass', 3200, 2)
  }

  // ---- bass
  if (style !== 'ambient' && s % 2 === 0) {
    const n = root + (rnd(s) > 0.78 ? scale[(rnd(s + 1) * scale.length) | 0] : 0)
    tone(musicBus, t, midi(n - 12), midi(n - 12), style === 'trap' ? 0.34 : 0.2, 0.22,
      style === 'rock' ? 'sawtooth' : 'square', 420)
  }

  // ---- chords / pad
  if (s % 8 === 0) {
    const dur = style === 'ambient' ? 3.4 : 1.1
    const g = style === 'ambient' ? 0.075 : 0.045
    for (const iv of [0, 3, 7, 10]) {
      const n = root + 12 + scale[(iv % scale.length)]
      tone(musicBus, t, midi(n), midi(n), dur, g, style === 'rock' ? 'sawtooth' : 'triangle', style === 'synth' ? 2400 : 1400)
      if (style === 'synth') tone(musicBus, t, midi(n) * 1.005, midi(n) * 1.005, dur, g * 0.8, 'sawtooth', 1800)
    }
  }

  // ---- lead
  const leadChance = style === 'synth' ? 0.45 : style === 'latin' ? 0.5 : style === 'rock' ? 0.4 : style === 'trap' ? 0.3 : 0.14
  if (rnd(s + 90) < leadChance) {
    const deg = scale[(rnd(s + 7) * scale.length) | 0]
    const oct = rnd(s + 11) > 0.6 ? 24 : 12
    const n = root + oct + deg
    const dur = style === 'ambient' ? 1.8 : 0.22 + rnd(s + 2) * 0.3
    tone(musicBus, t, midi(n), midi(n), dur, style === 'ambient' ? 0.05 : 0.075,
      style === 'rock' ? 'sawtooth' : style === 'latin' ? 'triangle' : 'square', 3600)
  }
}

/** Pump the sequencer; call every frame. */
export function updateRadio() {
  if (!ctx || !musicBus || station === 0) return
  const st = STATIONS[station]
  const spb = 60 / (st.bpm || 100) / 4
  const t = now()
  if (nextStepTime < t) nextStepTime = t + 0.02
  while (nextStepTime < t + 0.25) {
    scheduleStep(st, nextStepTime, step)
    nextStepTime += spb
    step++
    if (step >= 16) {
      step = 0
      bar++
      if (bar % 16 === 0) {
        trackSeed = (trackSeed * 1103515245 + 12345) >>> 8
        const names = TRACK_NAMES[st.style] ?? ['—']
        onTrackChange?.(names[trackSeed % names.length])
      }
    }
  }
}

/** Duck the music while something loud happens. */
export function duckMusic(amount: number, seconds: number) {
  if (!musicBus || !ctx) return
  const t = now()
  musicBus.gain.cancelScheduledValues(t)
  musicBus.gain.setValueAtTime(volMusic * (1 - amount), t)
  musicBus.gain.linearRampToValueAtTime(volMusic, t + seconds)
}

/** Thunder: a long low rumble, dulled and stretched by distance. */
export function thunder(distance: number) {
  if (!ctx || !sfxBus) return
  const t = now()
  const far = Math.min(1, distance / 900)
  const gain = 0.85 * (1 - far * 0.65)
  const cutoff = 900 - far * 720
  noise(sfxBus, t, 1.4 + far * 2.6, gain, 'lowpass', cutoff, 0.7)
  noise(sfxBus, t + 0.05, 0.5 + far * 0.6, gain * 0.5, 'bandpass', 180 + far * 60, 0.5)
  tone(sfxBus, t, 58 - far * 18, 26, 2.2 + far * 2, gain * 0.6, 'sine')
  // A close strike has a crack on the front of it.
  if (far < 0.35) {
    noise(sfxBus, t, 0.12, 0.7 * (1 - far), 'highpass', 2600)
  }
}
