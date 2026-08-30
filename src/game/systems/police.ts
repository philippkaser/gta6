import { HELI_POLICE, POLICE_CRUISER, POLICE_INTERCEPTOR, VEHICLES, domainOf } from '../defs'
import { nearestNode } from '../world/city'
import { spawnPed } from './peds'
import { resetVehicle } from './traffic'
import { freeVehicle, spawnTracer, type Vehicle, type World } from '../world/runtime'
import { sfx, sirenSet } from '../audio'
import { damagePlayer } from './peds'
import { hasLineOfSight } from './collision'

/** Heat required for each star. */
const THRESHOLDS = [0, 90, 320, 780, 1600, 3000]
const MAX_UNITS = [0, 2, 4, 6, 8, 11]
const COOL_DELAY = 9

let lastHeat = 0
let coolTimer = 0
let foundTimer = 0

export function resetWanted(w: World) {
  w.wanted = 0
  w.wantedHeat = 0
  lastHeat = 0
  coolTimer = 0
  foundTimer = 0
  for (const v of w.vehicles) {
    if (v.chasing) {
      v.chasing = false
      v.sirenOn = false
      if (v.role === 'police' && v.occupant !== 'player') v.alive = false
    }
  }
  for (const p of w.peds) {
    if (p.isCop && p.alive && p.state !== 'dead') p.alive = false
  }
}

function starsFor(heat: number) {
  let s = 0
  for (let i = 1; i < THRESHOLDS.length; i++) if (heat >= THRESHOLDS[i]) s = i
  return s
}

function spawnCruiser(w: World, stars: number) {
  const slot = freeVehicle(w)
  if (!slot) return null
  const p = w.player
  const nodes = w.city.nodes
  for (let attempt = 0; attempt < 50; attempt++) {
    const idx = (Math.random() * nodes.length) | 0
    const n = nodes[idx]
    if (!n.links.length) continue
    const d = Math.hypot(n.x - p.x, n.z - p.z)
    if (d < 92 || d > 230) continue
    resetVehicle(slot, stars >= 3 && Math.random() < 0.5 ? POLICE_INTERCEPTOR : POLICE_CRUISER)
    slot.role = 'police'
    slot.occupant = 'cop'
    slot.x = n.x
    slot.z = n.z
    slot.from = idx
    slot.to = n.links[(Math.random() * n.links.length) | 0]
    const b = nodes[slot.to]
    slot.heading = Math.atan2(b.x - n.x, b.z - n.z)
    slot.chasing = true
    slot.sirenOn = true
    slot.lightsOn = true
    slot.aiSpeedLimit = 20 + stars * 3.4
    slot.occupant = 'ai'
    return slot
  }
  return null
}

const angleDiff = (a: number, b: number) => {
  let d = a - b
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/** The chopper holds a slow orbit overhead and keeps a light on the player. */
function flyPursuit(w: World, v: Vehicle, dt: number) {
  const p = w.player
  const def = VEHICLES[v.def]

  v.sirenPhase += dt
  const orbit = w.time * 0.32
  const radius = 34
  const tx = p.x + Math.cos(orbit) * radius
  const tz = p.z + Math.sin(orbit) * radius

  const dx = tx - v.x
  const dz = tz - v.z
  const dist = Math.hypot(dx, dz)

  const desired = Math.atan2(dx, dz)
  v.steer = Math.max(-1, Math.min(1, angleDiff(desired, v.heading) * 1.6))
  // Only pitch into the run once roughly pointed the right way.
  const aligned = Math.max(0, Math.cos(angleDiff(desired, v.heading)))
  v.throttle = Math.max(-1, Math.min(1, (dist - 8) * 0.07)) * aligned

  const climbErr = v.holdY - v.y
  v.collective = 0.5 + Math.max(-0.42, Math.min(0.5, climbErr * 0.1))

  // Officers lean out and fire once the pursuit is serious.
  if (w.wanted >= 4) {
    v.respawnT -= dt
    if (v.respawnT <= 0 && hasLineOfSight(w, v.x, v.y, v.z, p.x, p.y + 1.2, p.z)) {
      v.respawnT = 0.5 + Math.random() * 0.5
      spawnTracer(w, v.x, v.y - 1, v.z, p.x + (Math.random() - 0.5) * 3, p.y + 1, p.z + (Math.random() - 0.5) * 3)
      if (Math.random() < 0.4) damagePlayer(w, 6)
    }
  }
  void def
}

function spawnHelicopter(w: World) {
  const slot = freeVehicle(w)
  if (!slot) return null
  const p = w.player
  const a = Math.random() * Math.PI * 2
  resetVehicle(slot, HELI_POLICE)
  slot.role = 'police'
  slot.occupant = 'ai'
  slot.x = p.x + Math.cos(a) * 190
  slot.z = p.z + Math.sin(a) * 190
  slot.y = 62
  slot.holdY = 44 + Math.random() * 10
  slot.heading = a + Math.PI
  slot.chasing = true
  slot.sirenOn = true
  slot.lightsOn = true
  return slot
}

function spawnFootCop(w: World) {
  const p = w.player
  const angle = Math.random() * Math.PI * 2
  const r = 30 + Math.random() * 26
  spawnPed(w, p.x + Math.cos(angle) * r, p.z + Math.sin(angle) * r, { cop: true })
}

export function updatePolice(w: World, dt: number) {
  const p = w.player

  // Heat only bleeds off once the player is genuinely out of contact. Committing
  // a fresh crime resets the clock even if nobody is currently looking.
  const gained = w.wantedHeat - lastHeat
  lastHeat = w.wantedHeat

  let contact = false
  for (const v of w.vehicles) {
    if (v.alive && v.chasing && Math.hypot(v.x - p.x, v.z - p.z) < 60) {
      contact = true
      break
    }
  }
  if (!contact) {
    for (const ped of w.peds) {
      if (ped.alive && ped.isCop && ped.state !== 'dead' && Math.hypot(ped.x - p.x, ped.z - p.z) < 45) {
        contact = true
        break
      }
    }
  }

  if (gained > 0.5 || contact) coolTimer = 0
  else coolTimer += dt

  const evading = coolTimer > COOL_DELAY
  if (evading && w.wantedHeat > 0) {
    w.wantedHeat = Math.max(0, w.wantedHeat - dt * (70 + w.wanted * 48))
    lastHeat = w.wantedHeat
  }

  const stars = starsFor(w.wantedHeat)
  if (stars !== w.wanted) {
    if (stars > w.wanted) sfx.wanted(stars)
    w.wanted = stars
    if (stars === 0) resetWanted(w)
  }

  if (w.wanted === 0) return

  // Maintain the pursuit fleet — but stop hunting once the player has shaken them.
  let units = 0
  for (const v of w.vehicles) if (v.alive && v.chasing) units++
  const want = evading ? 0 : MAX_UNITS[w.wanted]
  foundTimer -= dt
  if (units < want && foundTimer <= 0) {
    if (spawnCruiser(w, w.wanted)) foundTimer = Math.max(0.8, 3.2 - w.wanted * 0.5)
  }

  // Foot patrols arrive on an active scene. Spawning them next to a player who
  // has already shaken the pursuit would make escaping impossible.
  if (w.wanted >= 2 && contact) {
    let footCops = 0
    for (const ped of w.peds) if (ped.alive && ped.isCop && ped.state !== 'dead') footCops++
    const wantFoot = (w.wanted - 1) * 3
    if (footCops < wantFoot && Math.random() < dt * 1.4) spawnFootCop(w)
  }

  // Air support from three stars up.
  let heliCount = 0
  for (const v of w.vehicles) {
    if (v.alive && v.chasing && domainOf(VEHICLES[v.def]) === 'air') heliCount++
  }
  if (w.wanted >= 3 && heliCount < (w.wanted >= 5 ? 2 : 1) && !evading && Math.random() < dt * 0.5) {
    spawnHelicopter(w)
  }

  // Pursuit cars disgorge officers when they catch up.
  for (const v of w.vehicles) {
    if (!v.alive || !v.chasing) continue
    if (domainOf(VEHICLES[v.def]) === 'air') {
      flyPursuit(w, v, dt)
      continue
    }
    v.sirenPhase += dt
    const d = Math.hypot(v.x - p.x, v.z - p.z)
    v.aiSpeedLimit = 18 + w.wanted * 4 + (d > 90 ? 14 : 0)
    if (v.exploded && v.occupant === 'ai') {
      v.occupant = 'none'
      v.chasing = false
      for (let i = 0; i < 2; i++) spawnPed(w, v.x + (Math.random() - 0.5) * 4, v.z + (Math.random() - 0.5) * 4, { cop: true })
      continue
    }
    if (d < 18 && Math.abs(v.speed) < 3 && p.inVehicle < 0 && Math.random() < dt * 1.2) {
      spawnPed(w, v.x + (Math.random() - 0.5) * 4, v.z + (Math.random() - 0.5) * 4, { cop: true })
      v.occupant = 'ai'
    }
  }

  // Siren mix follows the closest active unit.
  let nearest = Infinity
  for (const v of w.vehicles) if (v.alive && v.chasing) nearest = Math.min(nearest, Math.hypot(v.x - p.x, v.z - p.z))
  if (p.inVehicle < 0 || !VEHICLES[w.vehicles[p.inVehicle]?.def ?? 0].emergency) {
    sirenSet(nearest < 120)
  }
}

/** Instantly place the player in a legal state (used by hospitals and cheats). */
export function clearHeat(w: World) {
  w.wantedHeat = 0
  lastHeat = 0
  resetWanted(w)
}

/** Nearest road node the player can be respawned onto. */
export function respawnNode(w: World, x: number, z: number) {
  const idx = nearestNode(w.city, x, z)
  return w.city.nodes[idx] ?? w.city.nodes[0]
}
