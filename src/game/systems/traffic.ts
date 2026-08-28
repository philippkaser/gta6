import { ROAD } from '../config'
import { CIVILIAN_VEHICLES, PAINTS, VEHICLES } from '../defs'
import { circleBlocked } from './collision'
import { collideVehicles, stepVehicle } from './vehicles'
import { freeVehicle, type Vehicle, type World } from '../world/runtime'

const LANE = ROAD * 0.24
const TARGET_TRAFFIC = 34
const TARGET_PARKED = 26
const SPAWN_MIN = 65
const SPAWN_MAX = 230
const DESPAWN = 330

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

function angleDiff(a: number, b: number) {
  let d = a - b
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/** Lane-centre target for a car travelling from node `from` to node `to`. */
function laneTarget(w: World, from: number, to: number, out: { x: number; z: number }) {
  const a = w.city.nodes[from]
  const b = w.city.nodes[to]
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len = Math.hypot(dx, dz) || 1
  const nx = dx / len
  const nz = dz / len
  // Offset to the right of travel so opposing traffic passes cleanly.
  out.x = b.x + nz * LANE
  out.z = b.z - nx * LANE
}

const tmpTarget = { x: 0, z: 0 }

function pickNextNode(w: World, at: number, from: number, goalX?: number, goalZ?: number): number {
  const node = w.city.nodes[at]
  const links = node.links
  if (!links.length) return from
  const prev = w.city.nodes[from]
  const inx = node.x - prev.x
  const inz = node.z - prev.z
  const inLen = Math.hypot(inx, inz) || 1

  let bestStraight = -1
  const options: number[] = []
  for (const l of links) {
    if (l === from && links.length > 1) continue
    options.push(l)
    const n = w.city.nodes[l]
    const dot = ((n.x - node.x) * inx + (n.z - node.z) * inz) / (inLen * (Math.hypot(n.x - node.x, n.z - node.z) || 1))
    if (dot > 0.9) bestStraight = l
  }
  if (!options.length) return from
  if (goalX !== undefined && goalZ !== undefined) {
    // Greedy descent toward the goal keeps pursuit cars on the road network.
    let best = options[0]
    let bestD = Infinity
    for (const o of options) {
      const n = w.city.nodes[o]
      const d = (n.x - goalX) ** 2 + (n.z - goalZ) ** 2
      if (d < bestD) {
        bestD = d
        best = o
      }
    }
    return best
  }
  if (bestStraight >= 0 && Math.random() < 0.62) return bestStraight
  return options[(Math.random() * options.length) | 0]
}

export function isGreenFor(w: World, nodeIdx: number, dirX: number, dirZ: number) {
  const n = w.city.nodes[nodeIdx]
  if (n.links.length < 3) return true // no signals on simple corners
  const phase = (((w.time / 15) | 0) + n.light) % 2 === 0
  const eastWest = Math.abs(dirX) > Math.abs(dirZ)
  return eastWest ? phase : !phase
}

/** Steering/throttle for one AI-driven car. */
export function driveAI(w: World, v: Vehicle, dt: number) {
  if (v.exploded) {
    v.throttle = 0
    v.braking = 1
    return
  }
  if (v.to < 0 || v.from < 0) {
    v.throttle = 0
    v.braking = 1
    return
  }

  laneTarget(w, v.from, v.to, tmpTarget)
  const dx = tmpTarget.x - v.x
  const dz = tmpTarget.z - v.z
  const dist = Math.hypot(dx, dz)

  if (dist < 7.5) {
    const next = v.chasing
      ? pickNextNode(w, v.to, v.from, w.player.x, w.player.z)
      : pickNextNode(w, v.to, v.from)
    v.from = v.to
    v.to = next
    laneTarget(w, v.from, v.to, tmpTarget)
  }

  // Close-quarters pursuit abandons the lane and drives straight at the target.
  if (v.chasing) {
    const pd = Math.hypot(w.player.x - v.x, w.player.z - v.z)
    if (pd < 28) {
      tmpTarget.x = w.player.x
      tmpTarget.z = w.player.z
    }
  }

  const desired = Math.atan2(tmpTarget.x - v.x, tmpTarget.z - v.z)
  const err = angleDiff(desired, v.heading)
  v.steer = clamp(err * 1.9, -1, 1)

  const def = VEHICLES[v.def]
  let limit = v.aiSpeedLimit

  // Slow into corners.
  limit *= 1 - clamp(Math.abs(err) * 0.85, 0, 0.72)

  // Obstacle scan along the lane ahead.
  const fx = Math.sin(v.heading)
  const fz = Math.cos(v.heading)
  const look = 5.5 + Math.abs(v.speed) * (v.chasing ? 0.55 : 0.95)
  let blocked = 0
  for (const o of w.vehicles) {
    if (o === v || !o.alive) continue
    const ox = o.x - v.x
    const oz = o.z - v.z
    const ahead = ox * fx + oz * fz
    if (ahead < 0.5 || ahead > look) continue
    const side = Math.abs(ox * Math.cos(v.heading) - oz * Math.sin(v.heading))
    if (side > def.wid * 0.95) continue
    blocked = Math.max(blocked, 1 - ahead / look)
  }
  if (!v.chasing) {
    const p = w.player
    if (p.inVehicle < 0) {
      const ox = p.x - v.x
      const oz = p.z - v.z
      const ahead = ox * fx + oz * fz
      const side = Math.abs(ox * Math.cos(v.heading) - oz * Math.sin(v.heading))
      if (ahead > 0.5 && ahead < look * 0.8 && side < def.wid) blocked = Math.max(blocked, 1 - ahead / look)
    }
  }

  // Signals.
  if (!v.chasing && !v.fleeing) {
    const node = w.city.nodes[v.to]
    const toNode = Math.hypot(node.x - v.x, node.z - v.z)
    if (toNode < 16 && toNode > 5 && !isGreenFor(w, v.to, fx, fz)) blocked = Math.max(blocked, 0.9)
  }

  limit *= 1 - blocked
  if (v.fleeing) limit *= 1.5

  const err2 = limit - v.speed
  if (err2 > 0.4) {
    v.throttle = clamp(err2 * 0.5, 0, 1)
    v.braking = 0
  } else if (err2 < -1.2) {
    v.throttle = 0
    v.braking = clamp(-err2 * 0.35, 0, 1)
  } else {
    v.throttle = 0.12
    v.braking = 0
  }

  // Unstick cars that get wedged on geometry.
  if (Math.abs(v.speed) < 0.6 && limit > 2) {
    v.stuck += dt
    if (v.stuck > 3.2) {
      v.throttle = -1
      v.steer = v.steer > 0 ? -1 : 1
    }
    if (v.stuck > 5.6) {
      v.stuck = 0
      v.to = v.chasing
        ? pickNextNode(w, v.to, v.from, w.player.x, w.player.z)
        : pickNextNode(w, v.to, v.from)
    }
  } else v.stuck = 0
}

function spawnPos(w: World): { x: number; z: number; from: number; to: number } | null {
  const p = w.player
  const nodes = w.city.nodes
  for (let attempt = 0; attempt < 40; attempt++) {
    const n = nodes[(Math.random() * nodes.length) | 0]
    if (!n.links.length) continue
    const d = Math.hypot(n.x - p.x, n.z - p.z)
    if (d < SPAWN_MIN || d > SPAWN_MAX) continue
    // Prefer spawns outside the player's forward cone.
    const dirX = (n.x - p.x) / d
    const dirZ = (n.z - p.z) / d
    const camF = -Math.sin(w.cam.yaw)
    const camZ = -Math.cos(w.cam.yaw)
    if (dirX * camF + dirZ * camZ > 0.45 && d < 130) continue
    const to = n.links[(Math.random() * n.links.length) | 0]
    const b = nodes[to]
    const t = 0.15 + Math.random() * 0.7
    const x = n.x + (b.x - n.x) * t
    const z = n.z + (b.z - n.z) * t
    if (circleBlocked(w.city, x, z, 2)) continue
    let clear = true
    for (const v of w.vehicles) {
      if (v.alive && Math.hypot(v.x - x, v.z - z) < 9) {
        clear = false
        break
      }
    }
    if (!clear) continue
    return { x, z, from: nodes.indexOf(n), to }
  }
  return null
}

export function spawnTrafficCar(w: World, defIdx?: number): Vehicle | null {
  const slot = freeVehicle(w)
  if (!slot) return null
  const pos = spawnPos(w)
  if (!pos) return null
  const def = defIdx ?? CIVILIAN_VEHICLES[(Math.random() * CIVILIAN_VEHICLES.length) | 0]
  resetVehicle(slot, def)
  slot.role = 'traffic'
  slot.x = pos.x
  slot.z = pos.z
  slot.from = pos.from
  slot.to = pos.to
  const a = w.city.nodes[pos.from]
  const b = w.city.nodes[pos.to]
  slot.heading = Math.atan2(b.x - a.x, b.z - a.z)
  slot.occupant = 'ai'
  slot.aiSpeedLimit = 11 + Math.random() * 9
  slot.speed = slot.aiSpeedLimit * 0.7
  slot.vx = Math.sin(slot.heading) * slot.speed
  slot.vz = Math.cos(slot.heading) * slot.speed
  return slot
}

export function resetVehicle(v: Vehicle, defIdx: number) {
  const def = VEHICLES[defIdx]
  v.alive = true
  v.def = defIdx
  v.vx = 0
  v.vz = 0
  v.vy = 0
  v.y = 0
  v.speed = 0
  v.steer = 0
  v.throttle = 0
  v.braking = 0
  v.handbrake = false
  v.wheelAngle = 0
  v.wheelSpin = 0
  v.roll = 0
  v.pitch = 0
  v.health = def.health
  v.burning = 0
  v.exploded = false
  v.occupant = 'none'
  v.from = -1
  v.to = -1
  v.goal = -1
  v.stuck = 0
  v.sirenOn = false
  v.sirenPhase = Math.random() * 6.28
  v.lightsOn = false
  v.fleeing = false
  v.chasing = false
  v.missionTag = ''
  v.respawnT = 0
  const paint = def.emergency === 'police'
    ? [0.05, 0.07, 0.12]
    : def.emergency === 'medic'
      ? [0.94, 0.94, 0.96]
      : def.emergency === 'fire'
        ? [0.72, 0.08, 0.06]
        : PAINTS[(Math.random() * PAINTS.length) | 0]
  v.color = [paint[0], paint[1], paint[2]]
}

function spawnParked(w: World): boolean {
  const slot = freeVehicle(w)
  if (!slot) return false
  const p = w.player
  const spawns = w.city.spawns
  for (let attempt = 0; attempt < 30; attempt++) {
    const s = spawns[(Math.random() * spawns.length) | 0]
    const d = Math.hypot(s.x - p.x, s.z - p.z)
    if (d < 30 || d > SPAWN_MAX) continue
    if (circleBlocked(w.city, s.x, s.z, 2.4)) continue
    let clear = true
    for (const v of w.vehicles) {
      if (v.alive && Math.hypot(v.x - s.x, v.z - s.z) < 8) {
        clear = false
        break
      }
    }
    if (!clear) continue
    const rare = Math.random() < 0.06
    const def = rare ? 5 + ((Math.random() * 2) | 0) : CIVILIAN_VEHICLES[(Math.random() * CIVILIAN_VEHICLES.length) | 0]
    resetVehicle(slot, def)
    slot.role = 'parked'
    slot.x = s.x
    slot.z = s.z
    slot.heading = Math.round(Math.atan2(s.x - p.x, s.z - p.z) / (Math.PI / 2)) * (Math.PI / 2)
    slot.heading = (Math.random() < 0.5 ? 0 : Math.PI) + Math.round(Math.random()) * Math.PI * 0.5
    return true
  }
  return false
}

/** Keep the streets populated relative to the player, and run every car. */
export function updateTraffic(w: World, dt: number) {
  const p = w.player
  let traffic = 0
  let parked = 0

  for (const v of w.vehicles) {
    if (!v.alive) continue
    const d = Math.hypot(v.x - p.x, v.z - p.z)
    const protectedCar = v.occupant === 'player' || v.role === 'mission' || v.id === p.inVehicle
    if (!protectedCar && (d > DESPAWN || (v.exploded && v.burning <= 0 && d > 90))) {
      v.alive = false
      continue
    }
    if (v.exploded) {
      v.respawnT += dt
      if (v.respawnT > 26 && d > 45) v.alive = false
    }
    if (v.role === 'traffic') traffic++
    if (v.role === 'parked') parked++

    if (v.occupant === 'ai' && v.id !== p.inVehicle) driveAI(w, v, dt)
    if (v.occupant !== 'player') stepVehicle(w, v, dt)
  }

  // Pairwise separation — the fleet is small enough for a direct sweep.
  const list = w.vehicles
  for (let i = 0; i < list.length; i++) {
    const a = list[i]
    if (!a.alive) continue
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]
      if (!b.alive) continue
      if (Math.abs(a.x - b.x) > 12 || Math.abs(a.z - b.z) > 12) continue
      collideVehicles(w, a, b)
    }
  }

  if (traffic < TARGET_TRAFFIC && Math.random() < 0.55) spawnTrafficCar(w)
  if (parked < TARGET_PARKED && Math.random() < 0.4) spawnParked(w)
}

/** Panic response when shots go off or a car explodes nearby. */
export function scatterTraffic(w: World, x: number, z: number, radius: number) {
  for (const v of w.vehicles) {
    if (!v.alive || v.occupant !== 'ai' || v.chasing) continue
    if (Math.hypot(v.x - x, v.z - z) > radius) continue
    v.fleeing = true
    v.aiSpeedLimit = 20 + Math.random() * 8
  }
}
