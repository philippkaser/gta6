/**
 * The city responds to itself.
 *
 * Two halves: a dispatcher that notices bodies, fires and firefights and sends
 * the appropriate service, and an ambient generator that stages street life near
 * the player so the world has something going on even when they do not.
 */
import { D } from '../config'
import { VEHICLES, domainOf } from '../defs'
import { districtAt, nearestNode, randomRoadPoint } from '../world/city'
import { Faction, freeVehicle, spawnParticle, type World } from '../world/runtime'
import { resetVehicle, spawnTrafficCar } from './traffic'
import { spawnPed } from './peds'
import { circleBlocked } from './collision'

export type IncidentKind = 'medical' | 'fire' | 'crime'

export interface Incident {
  kind: IncidentKind
  /** Where the thing actually happened. */
  x: number
  z: number
  /** Where a road vehicle can get to — the kerb the unit parks at. */
  rx: number
  rz: number
  age: number
  vehicle: number
  arrived: boolean
  respondersOut: boolean
}

const MEDIVAC = 14
const FIRE_ENGINE = 15
const POLICE_CRUISER = 12

/** Capped per kind, so a run of bodies can never starve the fire service. */
const MAX_PER_KIND = 2
const MAX_INCIDENTS = 6
const INCIDENT_TTL = 75
const RESPONSE_RADIUS = 260

const incidents: Incident[] = []
let scanTimer = 0
let ambientTimer = 25

export const activeIncidents = (): readonly Incident[] => incidents

/** Clear all incidents, returning any responders still en route to normal traffic. */
export function resetIncidents(w?: World) {
  if (w) for (const inc of incidents) closeIncident(w, inc)
  incidents.length = 0
  scanTimer = 0
  ambientTimer = 25
}

/** Dedupe within a kind only: a body next to a burning car needs both services. */
function hasIncidentNear(kind: IncidentKind, x: number, z: number, radius: number) {
  return incidents.some((i) => i.kind === kind && Math.hypot(i.x - x, i.z - z) < radius)
}

/** Send a service vehicle from off-screen toward the incident. */
function dispatch(w: World, inc: Incident) {
  const slot = freeVehicle(w)
  if (!slot) return false
  const nodes = w.city.nodes
  for (let attempt = 0; attempt < 90; attempt++) {
    const idx = (Math.random() * nodes.length) | 0
    const n = nodes[idx]
    if (!n.links.length) continue
    const d = Math.hypot(n.x - inc.rx, n.z - inc.rz)
    if (d < 70 || d > 380) continue
    if (Math.hypot(n.x - w.player.x, n.z - w.player.z) < 45) continue

    const def = inc.kind === 'medical' ? MEDIVAC : inc.kind === 'fire' ? FIRE_ENGINE : POLICE_CRUISER
    resetVehicle(slot, def)
    slot.role = 'mission' // protected from the traffic despawner while responding
    slot.occupant = 'ai'
    slot.x = n.x
    slot.z = n.z
    slot.from = idx
    slot.to = n.links[(Math.random() * n.links.length) | 0]
    const b = nodes[slot.to]
    slot.heading = Math.atan2(b.x - n.x, b.z - n.z)
    slot.goalX = inc.rx
    slot.goalZ = inc.rz
    slot.hasGoal = true
    slot.sirenOn = true
    slot.lightsOn = true
    slot.aiSpeedLimit = 27
    inc.vehicle = slot.id
    return true
  }
  return false
}

function openIncident(w: World, kind: IncidentKind, x: number, z: number) {
  if (incidents.length >= MAX_INCIDENTS) return
  if (incidents.filter((i) => i.kind === kind).length >= MAX_PER_KIND) return
  if (hasIncidentNear(kind, x, z, 55)) return
  // Units drive to the kerb; the crew covers the last stretch on foot. An
  // incident inside a block can be further from any road than any sane arrival
  // radius, so the response point is snapped to the network up front.
  const kerb = w.city.nodes[nearestNode(w.city, x, z)]
  const inc: Incident = {
    kind,
    x,
    z,
    rx: kerb ? kerb.x : x,
    rz: kerb ? kerb.z : z,
    age: 0,
    vehicle: -1,
    arrived: false,
    respondersOut: false,
  }
  incidents.push(inc)
  dispatch(w, inc)
}

/** Look for things in the world that deserve a response. */
function scanForIncidents(w: World) {
  const p = w.player

  for (const ped of w.peds) {
    if (!ped.alive || ped.state !== 'dead' || ped.deadT > 12) continue
    if (Math.hypot(ped.x - p.x, ped.z - p.z) > RESPONSE_RADIUS) continue
    openIncident(w, 'medical', ped.x, ped.z)
    break
  }

  for (const v of w.vehicles) {
    if (!v.alive || (v.burning <= 0 && !v.exploded)) continue
    if (domainOf(VEHICLES[v.def]) !== 'road') continue
    if (Math.hypot(v.x - p.x, v.z - p.z) > RESPONSE_RADIUS) continue
    openIncident(w, 'fire', v.x, v.z)
    break
  }

  // A firefight between crews brings the police, and it is not the player's fault.
  let fighters = 0
  let fx = 0
  let fz = 0
  for (const ped of w.peds) {
    if (!ped.alive || ped.state !== 'combat' || !ped.armed) continue
    if (ped.faction === Faction.Police || ped.faction === Faction.Enemy) continue
    if (ped.foe < 0) continue
    if (Math.hypot(ped.x - p.x, ped.z - p.z) > RESPONSE_RADIUS) continue
    fighters++
    fx += ped.x
    fz += ped.z
  }
  if (fighters >= 3) openIncident(w, 'crime', fx / fighters, fz / fighters)
}

function serviceIncident(w: World, inc: Incident, dt: number) {
  inc.age += dt

  // Dispatch can fail if the pool is full or no suitable approach exists; keep
  // trying rather than leaving an incident nobody was ever sent to.
  if (inc.vehicle < 0 && inc.age < 25) dispatch(w, inc)

  const v = inc.vehicle >= 0 ? w.vehicles[inc.vehicle] : null

  if (v && v.alive && !inc.arrived) {
    const d = Math.hypot(v.x - inc.rx, v.z - inc.rz)
    if (d < 22) {
      inc.arrived = true
      v.hasGoal = false
      v.throttle = 0
      v.braking = 1
      v.aiSpeedLimit = 0
    }
  }

  if (inc.arrived && !inc.respondersOut && v) {
    inc.respondersOut = true
    const faction = inc.kind === 'crime' ? Faction.Police : Faction.Civilian
    for (let i = 0; i < 2; i++) {
      const ped = spawnPed(w, v.x + (Math.random() - 0.5) * 5, v.z + (Math.random() - 0.5) * 5, {
        cop: inc.kind === 'crime',
        faction,
      })
      if (ped) {
        ped.mission = true // stays put rather than despawning mid-response
        ped.outfit = inc.kind === 'medical' ? 4 : inc.kind === 'fire' ? 6 : 10
      }
    }
  }

  // Firefighters actually put the fire out.
  if (inc.kind === 'fire' && inc.arrived) {
    for (const burning of w.vehicles) {
      if (!burning.alive || burning.burning <= 0) continue
      if (Math.hypot(burning.x - inc.x, burning.z - inc.z) > 34) continue
      burning.burning = Math.max(0, burning.burning - dt * 2.5)
      spawnParticle(w, burning.x + (Math.random() - 0.5) * 3, 1.6, burning.z + (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 2, 1.4, (Math.random() - 0.5) * 2,
        1.1, 0.7, 1, 0.85, 0.9, 0.95, 1.2, -0.3)
    }
  }
}

function closeIncident(w: World, inc: Incident) {
  const v = inc.vehicle >= 0 ? w.vehicles[inc.vehicle] : null
  if (v && v.alive && v.occupant !== 'player') {
    // Release the responder back into normal traffic rather than deleting it.
    v.role = 'traffic'
    v.hasGoal = false
    v.sirenOn = false
    v.aiSpeedLimit = 12 + Math.random() * 6
    const idx = nearestNode(w.city, v.x, v.z)
    const node = w.city.nodes[idx]
    if (node && node.links.length) {
      v.from = idx
      v.to = node.links[(Math.random() * node.links.length) | 0]
    }
  }
}

/* ------------------------------------------------------------ street life */

/** Stage something happening nearby: a crew meet or an impromptu street race. */
function stageAmbientEvent(w: World) {
  const p = w.player
  const roll = Math.random()

  if (roll < 0.5) {
    // A crew holding a corner in their own turf.
    const spot = randomRoadPoint(w.city, p, 70, 190)
    const turf = districtAt(w.city, spot.x, spot.z)
    const faction =
      turf === D.COMMERCIAL ? Faction.GangRed :
      turf === D.INDUSTRIAL ? Faction.GangBlue :
      turf === D.RESIDENTIAL ? Faction.GangGold : -1
    if (faction < 0) return
    for (let i = 0; i < 3 + ((Math.random() * 3) | 0); i++) {
      const a = Math.random() * Math.PI * 2
      const r = 3 + Math.random() * 7
      const x = spot.x + Math.cos(a) * r
      const z = spot.z + Math.sin(a) * r
      if (circleBlocked(w.city, x, z, 0.6)) continue
      spawnPed(w, x, z, { faction })
    }
    return
  }

  // A pack of cars running the strip together.
  const count = 2 + ((Math.random() * 3) | 0)
  for (let i = 0; i < count; i++) {
    const racer = spawnTrafficCar(w, 3 + ((Math.random() * 3) | 0))
    if (racer) {
      racer.aiSpeedLimit = 26 + Math.random() * 8
      racer.fleeing = true // reuses the "drive like you mean it" path
    }
  }
}

export function updateEvents(w: World, dt: number) {
  scanTimer -= dt
  if (scanTimer <= 0) {
    scanTimer = 2.5
    scanForIncidents(w)
  }

  for (let i = incidents.length - 1; i >= 0; i--) {
    const inc = incidents[i]
    serviceIncident(w, inc, dt)
    const v = inc.vehicle >= 0 ? w.vehicles[inc.vehicle] : null
    const lost = inc.vehicle >= 0 && (!v || !v.alive)
    const undispatched = inc.vehicle < 0 && inc.age > 25
    if (
      inc.age > INCIDENT_TTL ||
      lost ||
      undispatched ||
      Math.hypot(inc.x - w.player.x, inc.z - w.player.z) > 520
    ) {
      closeIncident(w, inc)
      incidents.splice(i, 1)
    }
  }

  ambientTimer -= dt
  if (ambientTimer <= 0) {
    ambientTimer = 45 + Math.random() * 60
    stageAmbientEvent(w)
  }
}
