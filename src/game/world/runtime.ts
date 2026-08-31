import { PLAYER } from '../config'
import type { CityData } from './city'

export type Occupant = 'none' | 'player' | 'ai' | 'cop'
export type VehicleRole = 'traffic' | 'parked' | 'police' | 'mission'

export interface Vehicle {
  id: number
  alive: boolean
  def: number
  role: VehicleRole
  x: number
  y: number
  z: number
  vx: number
  vz: number
  vy: number
  heading: number
  speed: number
  steer: number
  throttle: number
  braking: number
  handbrake: boolean
  wheelAngle: number
  wheelSpin: number
  roll: number
  pitch: number
  color: [number, number, number]
  health: number
  burning: number
  exploded: boolean
  occupant: Occupant
  from: number
  to: number
  goal: number
  /** Fixed destination for dispatched vehicles (ambulances, fire, responders). */
  goalX: number
  goalZ: number
  hasGoal: boolean
  stuck: number
  sirenOn: boolean
  sirenPhase: number
  /** Metres travelled since the last tyre mark was laid down. */
  skidDist: number
  /** Aircraft: main rotor angle and collective (0.5 holds altitude). */
  rotor: number
  collective: number
  /** Aircraft/boat AI: altitude or station to hold. */
  holdY: number
  lightsOn: boolean
  aiSpeedLimit: number
  fleeing: boolean
  chasing: boolean
  missionTag: string
  respawnT: number
}

export type PedState = 'walk' | 'idle' | 'flee' | 'combat' | 'dead' | 'stagger'

/**
 * Who shoots at whom. Civilians never fight; everyone else fights anyone from
 * a different faction, which is what makes turf wars and police responses fall
 * out of the same rule.
 */
export const enum Faction {
  Civilian = 0,
  Police = 1,
  GangRed = 2,
  GangBlue = 3,
  GangGold = 4,
  Enemy = 5,
}

export const FACTION_COUNT = 6

/** Faction A shoots at faction B. */
export const factionsHostile = (a: number, b: number) =>
  a !== b && a !== Faction.Civilian && b !== Faction.Civilian

/** Sentinel stored in `Ped.foe` when the target is the player. */
export const FOE_PLAYER = -2
export const FOE_NONE = -1

export interface Ped {
  id: number
  alive: boolean
  x: number
  y: number
  z: number
  vx: number
  vz: number
  heading: number
  speed: number
  state: PedState
  health: number
  outfit: number
  skin: number
  anim: number
  blockX: number
  blockZ: number
  perim: number
  dir: number
  hostile: boolean
  isCop: boolean
  mission: boolean
  faction: number
  armed: boolean
  /** FOE_NONE, FOE_PLAYER, or the id of another ped. */
  foe: number
  retarget: number
  fireCd: number
  alertT: number
  deadT: number
  fallen: number
  scale: number
}

export interface Projectile {
  alive: boolean
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
  kind: 'rocket' | 'grenade'
  damage: number
  splash: number
  friendly: boolean
}

export interface Particle {
  alive: boolean
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
  maxLife: number
  size: number
  kind: number // 0 spark 1 smoke 2 fire 3 blood 4 debris 5 glass 6 rain-splash
  r: number
  g: number
  b: number
  drag: number
  gravity: number
  spin: number
}

export interface Skid {
  alive: boolean
  x: number
  z: number
  heading: number
  life: number
  maxLife: number
  width: number
  strength: number
}

export interface Tracer {
  alive: boolean
  x0: number
  y0: number
  z0: number
  x1: number
  y1: number
  z1: number
  life: number
}

export interface Pickup {
  alive: boolean
  x: number
  y: number
  z: number
  kind: 'cash' | 'health' | 'armor' | 'ammo' | 'sigil' | 'mission' | 'weapon'
  value: number
  tag: string
  spin: number
}

export interface Marker {
  x: number
  z: number
  r: number
  kind: 'objective' | 'checkpoint' | 'shop' | 'mission' | 'activity'
  label: string
  id: string
}

export interface PlayerState {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  heading: number
  grounded: boolean
  health: number
  armor: number
  inVehicle: number // vehicle id or -1
  anim: number
  speed: number
  aiming: boolean
  crouching: boolean
  weapon: number
  fireCd: number
  reloadT: number
  clip: number[]
  ammo: number[]
  owned: boolean[]
  invuln: number
  dead: number
  recoil: number
  lastDamageT: number
}

export interface Explosion {
  x: number
  y: number
  z: number
  t: number
  power: number
}

const MAX_VEHICLES = 108
const MAX_PEDS = 168
const MAX_PROJECTILES = 64
const MAX_PARTICLES = 1400
const MAX_TRACERS = 96
const MAX_SKIDS = 420
const MAX_EXPLOSIONS = 12

function makeVehicle(id: number): Vehicle {
  return {
    id, alive: false, def: 0, role: 'traffic', x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0,
    goalX: 0, goalZ: 0, hasGoal: false,
    heading: 0, speed: 0, steer: 0, throttle: 0, braking: 0, handbrake: false,
    wheelAngle: 0, wheelSpin: 0, roll: 0, pitch: 0, color: [1, 1, 1], health: 1000,
    burning: 0, exploded: false, occupant: 'none', from: -1, to: -1, goal: -1, stuck: 0,
    sirenOn: false, sirenPhase: 0, skidDist: 0, rotor: 0, collective: 0.5, holdY: 0,
    lightsOn: false, aiSpeedLimit: 20, fleeing: false,
    chasing: false, missionTag: '', respawnT: 0,
  }
}

function makePed(id: number): Ped {
  return {
    id, alive: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, heading: 0, speed: 0, state: 'walk',
    health: 100, outfit: 0, skin: 0, anim: 0, blockX: 0, blockZ: 0, perim: 0, dir: 1,
    hostile: false, isCop: false, mission: false, faction: 0, armed: false,
    foe: -1, retarget: 0, fireCd: 0, alertT: 0, deadT: 0, fallen: 0, scale: 1,
  }
}

export interface World {
  city: CityData
  time: number // seconds since start
  clock: number // 0..24 in-game hours
  dayLength: number
  weather: number // 0 clear .. 1 storm
  weatherTarget: number
  wind: number
  /** Active lightning strike; `t` below zero means none. */
  lightning: { t: number; x: number; z: number; power: number; thunderAt: number }
  player: PlayerState
  vehicles: Vehicle[]
  peds: Ped[]
  projectiles: Projectile[]
  particles: Particle[]
  tracers: Tracer[]
  skids: Skid[]
  explosions: Explosion[]
  pickups: Pickup[]
  markers: Marker[]
  wanted: number
  wantedHeat: number
  wantedCool: number
  /** How angry each faction is at the player; decays over time. */
  gangAnger: Float32Array
  cam: { x: number; y: number; z: number; yaw: number; pitch: number; dist: number; shake: number; fov: number }
  stats: {
    kills: number
    pedsKilled: number
    copsKilled: number
    vehiclesDestroyed: number
    distance: number
    topSpeed: number
    airTime: number
    bestAir: number
    moneyEarned: number
    shotsFired: number
    hits: number
    deaths: number
    busts: number
    sigils: number
    missionsDone: number
    stuntsLanded: number
  }
  freeCam: boolean
  slowmo: number
  paused: boolean
}

let world: World | null = null

export function createWorld(city: CityData): World {
  world = {
    city,
    time: 0,
    clock: 17.8,
    dayLength: 900,
    weather: 0.12,
    weatherTarget: 0.12,
    wind: 0.3,
    lightning: { t: -1, x: 0, z: 0, power: 0, thunderAt: -1 },
    player: {
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, grounded: true,
      health: PLAYER.maxHealth, armor: 0, inVehicle: -1, anim: 0, speed: 0,
      aiming: false, crouching: false, weapon: 2, fireCd: 0, reloadT: 0,
      clip: [Infinity, Infinity, 15, 30, 8, 30, 8, 400, 1, 1],
      ammo: [Infinity, Infinity, 90, 180, 40, 210, 24, 1200, 6, 8],
      owned: [true, false, true, false, false, false, false, false, false, false],
      invuln: 0, dead: 0, recoil: 0, lastDamageT: -99,
    },
    vehicles: Array.from({ length: MAX_VEHICLES }, (_, i) => makeVehicle(i)),
    peds: Array.from({ length: MAX_PEDS }, (_, i) => makePed(i)),
    projectiles: Array.from({ length: MAX_PROJECTILES }, () => ({
      alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0,
      kind: 'rocket' as const, damage: 0, splash: 0, friendly: true,
    })),
    particles: Array.from({ length: MAX_PARTICLES }, () => ({
      alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1,
      size: 1, kind: 0, r: 1, g: 1, b: 1, drag: 1, gravity: 0, spin: 0,
    })),
    tracers: Array.from({ length: MAX_TRACERS }, () => ({
      alive: false, x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, life: 0,
    })),
    skids: Array.from({ length: MAX_SKIDS }, () => ({
      alive: false, x: 0, z: 0, heading: 0, life: 0, maxLife: 1, width: 0.25, strength: 1,
    })),
    explosions: Array.from({ length: MAX_EXPLOSIONS }, () => ({ x: 0, y: 0, z: 0, t: -1, power: 1 })),
    pickups: [],
    markers: [],
    wanted: 0,
    wantedHeat: 0,
    wantedCool: 0,
    gangAnger: new Float32Array(FACTION_COUNT),
    cam: { x: 0, y: 12, z: 20, yaw: 0, pitch: -0.22, dist: 7.4, shake: 0, fov: 68 },
    stats: {
      kills: 0, pedsKilled: 0, copsKilled: 0, vehiclesDestroyed: 0, distance: 0,
      topSpeed: 0, airTime: 0, bestAir: 0, moneyEarned: 0, shotsFired: 0, hits: 0,
      deaths: 0, busts: 0, sigils: 0, missionsDone: 0, stuntsLanded: 0,
    },
    freeCam: false,
    slowmo: 1,
    paused: false,
  }
  return world
}

export function getWorld(): World {
  if (!world) throw new Error('world not created')
  return world
}

export const hasWorld = () => world !== null

/* ------------------------------------------------------------------ pools */

export function spawnParticle(
  w: World, x: number, y: number, z: number, vx: number, vy: number, vz: number,
  life: number, size: number, kind: number, r: number, g: number, b: number,
  drag = 2, gravity = 0,
) {
  const p = w.particles
  for (let i = 0; i < p.length; i++) {
    const q = p[i]
    if (q.alive) continue
    q.alive = true
    q.x = x; q.y = y; q.z = z
    q.vx = vx; q.vy = vy; q.vz = vz
    q.life = life; q.maxLife = life; q.size = size; q.kind = kind
    q.r = r; q.g = g; q.b = b; q.drag = drag; q.gravity = gravity
    q.spin = Math.random() * 6.28
    return q
  }
  return null
}

export function spawnTracer(w: World, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  for (const t of w.tracers) {
    if (t.alive) continue
    t.alive = true
    t.x0 = x0; t.y0 = y0; t.z0 = z0
    t.x1 = x1; t.y1 = y1; t.z1 = z1
    t.life = 0.07
    return
  }
}

/**
 * Lay down a tyre mark, reusing the oldest slot once the pool is full so a long
 * drift never stops leaving rubber.
 */
export function spawnSkid(
  w: World, x: number, z: number, heading: number, width: number, strength: number,
) {
  let slot: Skid | null = null
  let oldest = Infinity
  for (const s of w.skids) {
    if (!s.alive) {
      slot = s
      break
    }
    if (s.life < oldest) {
      oldest = s.life
      slot = s
    }
  }
  if (!slot) return
  slot.alive = true
  slot.x = x
  slot.z = z
  slot.heading = heading
  slot.maxLife = 26
  slot.life = slot.maxLife
  slot.width = width
  slot.strength = Math.min(1, strength)
}

export function freeVehicle(w: World): Vehicle | null {
  for (const v of w.vehicles) if (!v.alive) return v
  return null
}

export function freePed(w: World): Ped | null {
  for (const p of w.peds) if (!p.alive) return p
  return null
}
