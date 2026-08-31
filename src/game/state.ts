import { create } from 'zustand'

export type Screen = 'title' | 'playing' | 'paused' | 'map' | 'stats' | 'settings' | 'dead' | 'busted' | 'controls' | 'shop'

export interface Notification {
  id: number
  title: string
  body: string
  kind: 'info' | 'good' | 'bad' | 'money' | 'mission'
  t: number
}

export interface Settings {
  quality: 'low' | 'medium' | 'high' | 'ultra'
  fov: number
  sensitivity: number
  invertY: boolean
  masterVolume: number
  musicVolume: number
  sfxVolume: number
  motionBlur: boolean
  showMinimap: boolean
  bloom: boolean
  volumetricLights: boolean
  hudScale: number
}

const DEFAULT_SETTINGS: Settings = {
  quality: 'high',
  fov: 68,
  sensitivity: 1,
  invertY: false,
  masterVolume: 0.8,
  musicVolume: 0.55,
  sfxVolume: 0.85,
  motionBlur: true,
  showMinimap: true,
  bloom: true,
  volumetricLights: true,
  hudScale: 1,
}

export interface Save {
  money: number
  completed: string[]
  sigils: number[]
  ownedWeapons: number[]
  stats: Record<string, number>
}

interface GameStore {
  screen: Screen
  ready: boolean
  loadProgress: number
  shadersReady: boolean

  health: number
  armor: number
  money: number
  wanted: number
  district: string
  clockLabel: string
  weatherLabel: string

  inVehicle: boolean
  vehicleName: string
  speedKph: number
  gear: number
  vehicleHealth: number
  altitude: number
  flying: boolean

  weapon: number
  clip: number
  ammo: number
  ownedWeapons: boolean[]

  objective: string
  objectiveSub: string
  objectiveTimer: number
  missionName: string
  missionActive: boolean
  activityName: string

  completed: string[]
  sigils: number
  totalSigils: number

  notifications: Notification[]
  subtitle: string
  subtitleSpeaker: string

  radio: number
  radioTrack: string
  shopId: string

  settings: Settings
  fps: number
  photoMode: boolean

  setScreen: (s: Screen) => void
  setReady: (r: boolean) => void
  setLoadProgress: (p: number) => void
  notify: (title: string, body?: string, kind?: Notification['kind']) => void
  dropNotification: (id: number) => void
  say: (speaker: string, line: string, ms?: number) => void
  patch: (p: Partial<GameStore>) => void
  updateSettings: (p: Partial<Settings>) => void
  markCompleted: (id: string) => void
  addMoney: (n: number) => void
}

let notifyId = 1
let subtitleTimer: ReturnType<typeof setTimeout> | null = null

export const useGame = create<GameStore>((set, get) => ({
  screen: 'title',
  ready: false,
  loadProgress: 0,
  shadersReady: false,

  health: 100,
  armor: 0,
  money: 500,
  wanted: 0,
  district: 'Vice Central',
  clockLabel: '17:48',
  weatherLabel: 'Clear',

  inVehicle: false,
  vehicleName: '',
  speedKph: 0,
  gear: 1,
  vehicleHealth: 1,
  altitude: 0,
  flying: false,

  weapon: 2,
  clip: 15,
  ammo: 90,
  ownedWeapons: [true, false, true, false, false, false, false, false, false, false],

  objective: '',
  objectiveSub: '',
  objectiveTimer: 0,
  missionName: '',
  missionActive: false,
  activityName: '',

  completed: [],
  sigils: 0,
  totalSigils: 60,

  notifications: [],
  subtitle: '',
  subtitleSpeaker: '',

  radio: 1,
  radioTrack: '',
  shopId: '',

  settings: loadSettings(),
  fps: 60,
  photoMode: false,

  setScreen: (screen) => set({ screen }),
  setReady: (ready) => set({ ready }),
  setLoadProgress: (loadProgress) => set({ loadProgress }),

  notify: (title, body = '', kind = 'info') => {
    const n: Notification = { id: notifyId++, title, body, kind, t: performance.now() }
    set((s) => ({ notifications: [...s.notifications.slice(-4), n] }))
    setTimeout(() => get().dropNotification(n.id), 5200)
  },
  dropNotification: (id) => set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),

  say: (speaker, line, ms = 3800) => {
    set({ subtitle: line, subtitleSpeaker: speaker })
    if (subtitleTimer) clearTimeout(subtitleTimer)
    subtitleTimer = setTimeout(() => set({ subtitle: '', subtitleSpeaker: '' }), ms)
  },

  patch: (p) => set(p as never),
  updateSettings: (p) =>
    set((s) => {
      const settings = { ...s.settings, ...p }
      try {
        localStorage.setItem('nh.settings', JSON.stringify(settings))
      } catch {
        /* storage unavailable — keep the session-only value */
      }
      return { settings }
    }),
  markCompleted: (id) => set((s) => (s.completed.includes(id) ? s : { completed: [...s.completed, id] })),
  addMoney: (n) => set((s) => ({ money: Math.max(0, s.money + n) })),
}))

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem('nh.settings')
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_SETTINGS }
}

export function saveGame(save: Save) {
  try {
    localStorage.setItem('nh.save', JSON.stringify(save))
  } catch {
    /* ignore */
  }
}

export function loadGame(): Save | null {
  try {
    const raw = localStorage.getItem('nh.save')
    if (raw) return JSON.parse(raw)
  } catch {
    /* ignore */
  }
  return null
}
