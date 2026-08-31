import { D, DISTRICT_NAMES, PLAYER, WATER_Y } from './config'
import { MISSIONS, WEAPONS } from './defs'
import { districtAt, overWater, randomRoadPoint } from './world/city'
import { getWorld, spawnParticle, type World } from './world/runtime'
import { updatePlayer, type PlayerEvents } from './systems/player'
import { updateTraffic } from './systems/traffic'
import { updatePeds } from './systems/peds'
import { updatePolice, clearHeat } from './systems/police'
import { updateParticles, updateProjectiles } from './systems/combat'
import { sidewalkNear } from './systems/collision'
import { damagePlayer } from './systems/peds'
import { damageVehicle } from './systems/vehicles'
import {
  markerAt, missionActive, startActivity, startMission,
  updateMissions, type MissionCallbacks,
} from './systems/missions'
import { resetIncidents, updateEvents } from './systems/events'
import { sfx, thunder, updateRadio } from './audio'

export interface EngineCallbacks extends MissionCallbacks, PlayerEvents {
  sigil: (total: number) => void
  openShop: (id: string) => void
}

const SIGIL_COUNT = 60
let accumulator = 0
let markerCooldown = 0
let rainAccum = 0
let ambientTimer = 0

export function seedCollectibles(w: World, collected: number[]) {
  if (w.pickups.some((p) => p.kind === 'sigil')) return
  for (let i = 0; i < SIGIL_COUNT; i++) {
    if (collected.includes(i)) continue
    const pt = randomRoadPoint(w.city, { x: 0, z: 0 }, 40, 1e9)
    const a = (i * 2.39996) % (Math.PI * 2)
    w.pickups.push({
      alive: true,
      x: pt.x + Math.cos(a) * 7,
      y: 1.4,
      z: pt.z + Math.sin(a) * 7,
      kind: 'sigil',
      value: i,
      tag: `sigil${i}`,
      spin: Math.random() * 6.28,
    })
  }
}

/** Scatter one crate per weapon tier so the whole arsenal is reachable. */
export function seedWeapons(w: World) {
  if (w.pickups.some((p) => p.kind === 'weapon')) return
  for (let idx = 1; idx < WEAPONS.length; idx++) {
    const copies = idx <= 3 ? 4 : idx <= 5 ? 3 : 2
    for (let k = 0; k < copies; k++) {
      const pt = randomRoadPoint(w.city, { x: 0, z: 0 }, 60, 1e9)
      w.pickups.push({
        alive: true,
        x: pt.x + (Math.random() - 0.5) * 14,
        y: 1.2,
        z: pt.z + (Math.random() - 0.5) * 14,
        kind: 'weapon',
        value: idx,
        tag: WEAPONS[idx].name,
        spin: Math.random() * 6.28,
      })
    }
  }
}

/** Place restock pickups around the city so a fight is always survivable. */
export function seedPickups(w: World) {
  if (w.pickups.some((p) => p.kind === 'health')) return
  for (let i = 0; i < 40; i++) {
    const pt = randomRoadPoint(w.city, { x: 0, z: 0 }, 30, 1e9)
    const roll = i % 4
    w.pickups.push({
      alive: true,
      x: pt.x + (Math.random() - 0.5) * 12,
      y: 1.1,
      z: pt.z + (Math.random() - 0.5) * 12,
      kind: roll === 0 ? 'health' : roll === 1 ? 'armor' : 'ammo',
      value: roll === 0 ? 40 : roll === 1 ? 50 : 0,
      tag: '',
      spin: Math.random() * 6.28,
    })
  }
}

/**
 * Clear the module-level state the systems keep between frames. Without this a
 * second world in the same page inherits the previous one's incidents and heat.
 */
export function resetSystems(w: World) {
  resetIncidents(w)
  clearHeat(w)
  accumulator = 0
  markerCooldown = 0
  rainAccum = 0
  ambientTimer = 0
}

export function respawnPlayer(w: World, busted: boolean) {
  const p = w.player
  const road = randomRoadPoint(w.city, p, 90, 400)
  const pt = sidewalkNear(w.city, road.x, road.z)
  p.x = pt.x
  p.z = pt.z
  p.y = 0
  p.vx = 0
  p.vz = 0
  p.vy = 0
  p.health = busted ? PLAYER.maxHealth : PLAYER.maxHealth * 0.6
  p.armor = 0
  p.dead = 0
  p.invuln = 3
  p.inVehicle = -1
  p.reloadT = 0
  clearHeat(w)
  if (busted) w.stats.busts++
  else w.stats.deaths++
}

/**
 * Lightning intensity for a strike `t` seconds old: two or three rapid pulses
 * rather than one flat flash, which is what makes it read as lightning.
 */
export function flashProfile(t: number, power: number): number {
  if (t < 0 || t > 0.55) return 0
  const pulse = (at: number, width: number, amp: number) =>
    t < at ? 0 : Math.exp(-(((t - at) / width) ** 2)) * amp
  return (pulse(0, 0.045, 1) + pulse(0.11, 0.03, 0.55) + pulse(0.24, 0.05, 0.32)) * power
}

function updateLightning(w: World, dt: number) {
  const bolt = w.lightning

  if (bolt.t >= 0) {
    bolt.t += dt
    if (bolt.thunderAt >= 0 && bolt.t >= bolt.thunderAt) {
      thunder(Math.hypot(bolt.x - w.player.x, bolt.z - w.player.z))
      bolt.thunderAt = -1
    }
    // Keep the strike alive until its thunder has been heard.
    if (bolt.t > 0.6 && bolt.thunderAt < 0) bolt.t = -1
  }

  if (bolt.t >= 0 || w.weather < 0.72) return
  // Roughly one strike every eight seconds at full storm.
  if (Math.random() > dt * (w.weather - 0.72) * 1.6) return

  const angle = Math.random() * Math.PI * 2
  const dist = 90 + Math.random() * 900
  bolt.x = w.player.x + Math.cos(angle) * dist
  bolt.z = w.player.z + Math.sin(angle) * dist
  bolt.power = 0.55 + Math.random() * 0.45
  bolt.t = 0
  // Sound travels about 340 m/s; the delay is what sells the distance.
  bolt.thunderAt = dist / 340
}

function updateWeather(w: World, dt: number) {
  // The in-game clock advances continuously; a full cycle is `dayLength` seconds.
  w.clock = (w.clock + (24 / w.dayLength) * dt) % 24

  if (Math.random() < dt * 0.008) {
    const roll = Math.random()
    w.weatherTarget = roll < 0.45 ? 0.05 : roll < 0.72 ? 0.3 : roll < 0.9 ? 0.62 : 0.95
  }
  w.weather += (w.weatherTarget - w.weather) * Math.min(1, dt * 0.09)
  w.wind = 0.25 + w.weather * 0.85 + Math.sin(w.time * 0.11) * 0.15

  // Rain particles rain down around the player only.
  if (w.weather > 0.45) {
    rainAccum += dt * (w.weather - 0.45) * 430
    const p = w.player
    while (rainAccum >= 1) {
      rainAccum -= 1
      const a = Math.random() * Math.PI * 2
      const r = Math.random() * 26
      spawnParticle(
        w, p.x + Math.cos(a) * r, 14 + Math.random() * 8, p.z + Math.sin(a) * r,
        w.wind * 2.4, -30 - Math.random() * 9, w.wind * 0.8,
        0.72, 0.055, 6, 0.6, 0.7, 0.86, 0, 0,
      )
    }
  }
}

function updatePickups(w: World, dt: number, cb: EngineCallbacks) {
  for (const p of w.pickups) p.spin += dt * 1.8
  // Collection itself happens in the player update; here we only track sigils.
  void cb
}

function updateMarkers(w: World, dt: number, cb: EngineCallbacks, completed: string[]) {
  markerCooldown = Math.max(0, markerCooldown - dt)
  if (missionActive() || markerCooldown > 0) return
  const p = w.player
  const m = markerAt(w, p.x, p.z)
  if (!m) return
  if (m.kind === 'mission') {
    const def = MISSIONS.find((x) => x.id === m.id)
    if (def && !completed.includes(def.id)) {
      cb.say('Lena', def.brief)
      startMission(w, def.id, cb)
      markerCooldown = 2
    }
  } else if (m.kind === 'activity') {
    startActivity(w, m.id, cb)
    markerCooldown = 2
  } else if (m.kind === 'shop' && p.inVehicle < 0) {
    cb.openShop(m.id)
    markerCooldown = 3
  }
}

/** The sea is not swimmable: it drags you down and drowns you. */
function updateWater(w: World, dt: number) {
  const p = w.player
  // Must be the surface test, not the district: carriageways run through cells
  // the district map calls water, and drowning on those made the game
  // unplayable from a fifth of all start positions.
  if (!overWater(w.city, p.x, p.z)) return
  const veh = p.inVehicle >= 0 ? w.vehicles[p.inVehicle] : null
  if (veh) {
    veh.vx *= 1 - Math.min(1, dt * 2.4)
    veh.vz *= 1 - Math.min(1, dt * 2.4)
    veh.y = Math.max(WATER_Y - 1.4, veh.y - dt * 1.1)
    damageVehicle(w, veh, dt * 110)
    if (Math.random() < dt * 8) {
      spawnParticle(w, veh.x + (Math.random() - 0.5) * 3, 0.1, veh.z + (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 2, 1.6 + Math.random() * 2, (Math.random() - 0.5) * 2,
        0.7, 0.3, 1, 0.7, 0.82, 0.9, 1.4, 3)
    }
  } else {
    p.vx *= 1 - Math.min(1, dt * 3.2)
    p.vz *= 1 - Math.min(1, dt * 3.2)
    // Sink below the surface rather than standing on it.
    p.y = Math.max(WATER_Y - 0.45, p.y - dt * 1.5)
    damagePlayer(w, dt * 26)
    if (Math.random() < dt * 6) {
      spawnParticle(w, p.x + (Math.random() - 0.5) * 1.2, 0.1, p.z + (Math.random() - 0.5) * 1.2,
        (Math.random() - 0.5) * 1.4, 1.2 + Math.random(), (Math.random() - 0.5) * 1.4,
        0.6, 0.2, 1, 0.72, 0.84, 0.92, 1.6, 3)
    }
  }
}

function ambientLife(w: World, dt: number) {
  ambientTimer -= dt
  if (ambientTimer > 0) return
  ambientTimer = 4 + Math.random() * 7
  const p = w.player
  const dist = districtAt(w.city, p.x, p.z)
  // Steam vents downtown, gulls at the beach — small signs of a living city.
  if (dist === D.DOWNTOWN || dist === D.INDUSTRIAL) {
    const a = Math.random() * Math.PI * 2
    const r = 18 + Math.random() * 40
    for (let i = 0; i < 14; i++) {
      spawnParticle(
        w, p.x + Math.cos(a) * r, 0.2, p.z + Math.sin(a) * r,
        (Math.random() - 0.5) * 0.5, 1.4 + Math.random() * 1.2, (Math.random() - 0.5) * 0.5,
        2.6 + Math.random() * 2, 1.4 + Math.random() * 1.6, 1, 0.55, 0.58, 0.62, 0.5, -0.35,
      )
    }
  }
}

const MAX_STEP = 1 / 30

/** Advance the whole simulation. Called once per rendered frame. */
export function stepGame(dt: number, cb: EngineCallbacks, completed: string[], collectedSigils: number[]) {
  const w = getWorld()
  if (w.paused) return

  // Clamp long frames so a background tab cannot teleport every car.
  accumulator += Math.min(dt, 0.25)
  let steps = 0
  while (accumulator >= MAX_STEP && steps < 4) {
    const step = MAX_STEP
    accumulator -= step
    steps++
    w.time += step

    updateWeather(w, step)
    updateLightning(w, step)
    updatePlayer(w, step, cb)
    updateTraffic(w, step)
    updatePeds(w, step)
    updatePolice(w, step)
    updateProjectiles(w, step)
    updateParticles(w, step)
    updatePickups(w, step, cb)
    updateMarkers(w, step, cb, completed)
    updateWater(w, step)
    updateMissions(w, step, cb)
    updateEvents(w, step)
    ambientLife(w, step)
  }

  updateRadio()
  void collectedSigils
}

/** Current flash level, for the renderer. */
export const lightningFlash = (w: World) => flashProfile(w.lightning.t, w.lightning.power)

export function playerContext(w: World) {
  const p = w.player
  const hours = Math.floor(w.clock)
  const mins = Math.floor((w.clock - hours) * 60)
  return {
    district: DISTRICT_NAMES[districtAt(w.city, p.x, p.z)] ?? 'Vice City',
    clockLabel: `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
    weatherLabel:
      w.weather < 0.2 ? 'Clear' : w.weather < 0.45 ? 'Hazy' : w.weather < 0.7 ? 'Rain' : 'Thunderstorm',
    weaponName: WEAPONS[p.weapon].name,
  }
}

export function onPickupCollected(w: World, kind: string, value: number, tag: string, cb: EngineCallbacks, collected: number[]) {
  if (kind === 'sigil') {
    if (!collected.includes(value)) collected.push(value)
    w.stats.sigils = collected.length
    cb.sigil(collected.length)
    cb.notify('Neon Sigil', `${collected.length}/${SIGIL_COUNT} found`, 'good')
    if (collected.length === SIGIL_COUNT) cb.notify('All sigils found', 'The city is yours.', 'money')
  } else if (kind === 'cash') {
    cb.money(value)
  } else if (kind === 'health') {
    cb.notify('Health restored', '', 'good')
  } else if (kind === 'armor') {
    cb.notify('Armor', '', 'good')
  } else if (kind === 'ammo') {
    cb.notify('Ammo', '', 'good')
  } else if (kind === 'weapon') {
    cb.notify('Weapon acquired', WEAPONS[value]?.name ?? '', 'good')
  }
  void tag
  void sfx
}

export const SIGILS_TOTAL = SIGIL_COUNT
