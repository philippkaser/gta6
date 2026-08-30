import { D, ROAD } from '../config'
import { VEHICLES } from '../defs'
import { districtAt } from '../world/city'
import { freePed, spawnParticle, spawnTracer, type Ped, type World } from '../world/runtime'
import { hasLineOfSight, raycastAll, resolveCircle } from './collision'
import { scatterTraffic } from './traffic'

const SIDEWALK_OFF = ROAD / 2 - 1.7
const TARGET_PEDS = 46
const SPAWN_MIN = 22
const SPAWN_MAX = 115
const DESPAWN = 190

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

function angleDiff(a: number, b: number) {
  let d = a - b
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/** Pedestrians walk the road graph offset onto the sidewalk edge. */
function pedTarget(w: World, from: number, to: number, side: number, out: { x: number; z: number }) {
  const a = w.city.nodes[from]
  const b = w.city.nodes[to]
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len = Math.hypot(dx, dz) || 1
  out.x = b.x + (dz / len) * SIDEWALK_OFF * side
  out.z = b.z - (dx / len) * SIDEWALK_OFF * side
}

const tmp = { x: 0, z: 0 }

function nextNode(w: World, at: number, from: number) {
  const links = w.city.nodes[at].links
  if (!links.length) return from
  const opts = links.filter((l) => l !== from)
  if (!opts.length) return from
  return opts[(Math.random() * opts.length) | 0]
}

export function spawnPed(
  w: World, x?: number, z?: number, opts?: { hostile?: boolean; cop?: boolean; mission?: boolean },
): Ped | null {
  const slot = freePed(w)
  if (!slot) return null
  const p = w.player

  let px = x
  let pz = z
  let from = -1
  let to = -1

  if (px === undefined || pz === undefined) {
    const nodes = w.city.nodes
    let found = false
    for (let attempt = 0; attempt < 40; attempt++) {
      const idx = (Math.random() * nodes.length) | 0
      const n = nodes[idx]
      if (!n.links.length) continue
      const d = Math.hypot(n.x - p.x, n.z - p.z)
      if (d < SPAWN_MIN || d > SPAWN_MAX) continue
      const dist = districtAt(w.city, n.x, n.z)
      const density =
        dist === D.DOWNTOWN || dist === D.COMMERCIAL ? 1 :
        dist === D.RESIDENTIAL || dist === D.BEACH ? 0.65 :
        dist === D.PARK ? 0.55 : 0.22
      if (Math.random() > density) continue
      from = idx
      to = n.links[(Math.random() * n.links.length) | 0]
      const side = Math.random() < 0.5 ? 1 : -1
      pedTarget(w, from, to, side, tmp)
      const t = Math.random()
      px = n.x + (tmp.x - n.x) * t
      pz = n.z + (tmp.z - n.z) * t
      slot.dir = side
      found = true
      break
    }
    if (!found) return null
  }

  slot.alive = true
  slot.x = px!
  slot.z = pz!
  slot.y = 0
  slot.vx = 0
  slot.vz = 0
  slot.heading = Math.random() * Math.PI * 2
  slot.speed = 0
  slot.state = 'walk'
  slot.health = opts?.cop ? 130 : opts?.hostile ? 110 : 100
  slot.outfit = (Math.random() * 10) | 0
  slot.skin = (Math.random() * 6) | 0
  slot.anim = Math.random() * 10
  slot.blockX = from
  slot.blockZ = to
  slot.perim = 0
  slot.hostile = opts?.hostile ?? false
  slot.isCop = opts?.cop ?? false
  slot.mission = opts?.mission ?? false
  slot.fireCd = 0.6 + Math.random()
  slot.alertT = 0
  slot.deadT = 0
  slot.fallen = 0
  slot.scale = 0.93 + Math.random() * 0.14
  if (slot.isCop) slot.outfit = 10
  if (slot.hostile && !slot.isCop) slot.outfit = 11
  if (from < 0) {
    // Placed explicitly (mission spawns) — attach to the nearest walk edge lazily.
    slot.blockX = -1
    slot.blockZ = -1
  }
  return slot
}

export function damagePed(w: World, ped: Ped, amount: number, fromPlayer: boolean, dirX = 0, dirZ = 0) {
  if (ped.state === 'dead') return
  ped.health -= amount
  ped.alertT = 8
  for (let k = 0; k < 5; k++) {
    spawnParticle(w, ped.x, 1.1 + Math.random() * 0.5, ped.z,
      dirX * 2 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, dirZ * 2 + (Math.random() - 0.5) * 3,
      0.5, 0.09, 3, 0.62, 0.05, 0.08, 3, 9)
  }
  if (ped.state !== 'combat') ped.state = 'flee'
  if (ped.health <= 0) {
    ped.state = 'dead'
    ped.deadT = 0
    ped.vx = dirX * 3
    ped.vz = dirZ * 3
    if (fromPlayer) {
      w.stats.kills++
      if (ped.isCop) {
        w.stats.copsKilled++
        w.wantedHeat += 260
      } else {
        w.stats.pedsKilled++
        if (!ped.hostile) w.wantedHeat += 120
      }
    }
    panic(w, ped.x, ped.z, 40)
  } else if (fromPlayer && !ped.hostile && !ped.isCop) {
    w.wantedHeat += 22
  }
}

/** Broadcast a scare to nearby civilians and traffic. */
export function panic(w: World, x: number, z: number, radius: number) {
  for (const p of w.peds) {
    if (!p.alive || p.state === 'dead' || p.hostile || p.isCop) continue
    if (Math.hypot(p.x - x, p.z - z) > radius) continue
    p.state = 'flee'
    p.alertT = 6 + Math.random() * 4
  }
  scatterTraffic(w, x, z, radius * 1.4)
}

function pedShoot(w: World, ped: Ped) {
  const p = w.player
  const ex = p.x
  const ey = p.inVehicle >= 0 ? 0.9 : 1.3
  const ez = p.z
  const ox = ped.x
  const oy = 1.42
  const oz = ped.z
  let dx = ex - ox
  let dy = ey - oy
  let dz = ez - oz
  const len = Math.hypot(dx, dy, dz) || 1
  dx /= len
  dy /= len
  dz /= len
  const spread = ped.isCop ? 0.045 : 0.07
  dx += (Math.random() - 0.5) * spread
  dy += (Math.random() - 0.5) * spread
  dz += (Math.random() - 0.5) * spread
  const n = Math.hypot(dx, dy, dz)
  dx /= n
  dy /= n
  dz /= n

  const hit = raycastAll(w, ox, oy, oz, dx, dy, dz, 90, -1, ped.id)
  const tx = hit.hit ? hit.x : ox + dx * 90
  const ty = hit.hit ? hit.y : oy + dy * 90
  const tz = hit.hit ? hit.z : oz + dz * 90
  spawnTracer(w, ox, oy, oz, tx, ty, tz)
  spawnParticle(w, ox + dx, oy, oz + dz, dx * 2, 0.6, dz * 2, 0.06, 0.55, 0, 1, 0.85, 0.5, 6, 0)

  // Player hit test — cheap sphere test against the pursued target.
  const toPlayerX = ex - ox
  const toPlayerY = ey - oy
  const toPlayerZ = ez - oz
  const along = toPlayerX * dx + toPlayerY * dy + toPlayerZ * dz
  if (along > 0 && along < len + 1) {
    const cx = ox + dx * along - ex
    const cy = oy + dy * along - ey
    const cz = oz + dz * along - ez
    const miss = Math.hypot(cx, cy, cz)
    const radius = p.inVehicle >= 0 ? 1.3 : 0.55
    if (miss < radius && (!hit.hit || hit.t > len - 1.2)) {
      damagePlayer(w, ped.isCop ? 9 : 7)
    }
  }
}

export function damagePlayer(w: World, amount: number) {
  const p = w.player
  if (p.invuln > 0 || p.dead > 0) return
  p.lastDamageT = w.time
  if (p.armor > 0) {
    const absorbed = Math.min(p.armor, amount * 0.72)
    p.armor -= absorbed
    amount -= absorbed
  }
  p.health -= amount
  w.cam.shake = Math.min(1.4, w.cam.shake + amount * 0.012)
  // Only zero the health here. `updatePlayer` owns the death transition so the
  // onDied callback — and therefore the respawn — always fires exactly once.
  if (p.health <= 0) p.health = 0
}

export function updatePeds(w: World, dt: number) {
  const p = w.player
  let count = 0

  for (const ped of w.peds) {
    if (!ped.alive) continue
    const d = Math.hypot(ped.x - p.x, ped.z - p.z)

    if (ped.state === 'dead') {
      ped.deadT += dt
      ped.fallen = Math.min(1, ped.fallen + dt * 3.4)
      ped.x += ped.vx * dt
      ped.z += ped.vz * dt
      ped.vx *= 1 - Math.min(1, dt * 6)
      ped.vz *= 1 - Math.min(1, dt * 6)
      if (ped.deadT > 22 && d > 40) ped.alive = false
      continue
    }

    if (!ped.mission && (d > DESPAWN || (d > 80 && ped.state === 'walk' && Math.random() < dt * 0.05))) {
      ped.alive = false
      continue
    }
    count++

    ped.alertT = Math.max(0, ped.alertT - dt)

    let desiredSpeed = 0
    let desiredHeading = ped.heading

    if (ped.hostile || ped.isCop) {
      const inRange = d < (ped.isCop ? 34 : 30)
      const canSee = inRange && hasLineOfSight(w, ped.x, 1.4, ped.z, p.x, p.inVehicle >= 0 ? 1 : 1.3, p.z)
      const engaged = ped.isCop ? w.wanted > 0 : true
      if (engaged && canSee) {
        ped.state = 'combat'
        desiredHeading = Math.atan2(p.x - ped.x, p.z - ped.z)
        desiredSpeed = d > 12 ? 4.6 : d < 6 ? -1.6 : 0
        ped.fireCd -= dt
        if (ped.fireCd <= 0) {
          pedShoot(w, ped)
          ped.fireCd = ped.isCop ? 0.34 + Math.random() * 0.4 : 0.45 + Math.random() * 0.55
        }
      } else if (engaged && d < 130) {
        ped.state = 'combat'
        desiredHeading = Math.atan2(p.x - ped.x, p.z - ped.z)
        desiredSpeed = 5.4
      } else {
        ped.state = 'walk'
      }
    } else if (ped.state === 'flee' && ped.alertT > 0) {
      const away = Math.atan2(ped.x - p.x, ped.z - p.z)
      desiredHeading = away
      desiredSpeed = 6.4
    } else if (ped.state === 'flee') {
      ped.state = 'walk'
    }

    if (ped.state === 'walk') {
      if (ped.blockX < 0 || ped.blockZ < 0) {
        // Mission-placed peds idle in place with small wanders.
        desiredSpeed = 0
        if (Math.random() < dt * 0.4) desiredHeading = Math.random() * Math.PI * 2
      } else {
        pedTarget(w, ped.blockX, ped.blockZ, ped.dir, tmp)
        const dx = tmp.x - ped.x
        const dz = tmp.z - ped.z
        if (Math.hypot(dx, dz) < 2.4) {
          const nx = nextNode(w, ped.blockZ, ped.blockX)
          ped.blockX = ped.blockZ
          ped.blockZ = nx
          if (Math.random() < 0.18) ped.dir *= -1
          pedTarget(w, ped.blockX, ped.blockZ, ped.dir, tmp)
        }
        desiredHeading = Math.atan2(tmp.x - ped.x, tmp.z - ped.z)
        desiredSpeed = 1.5 + (ped.id % 7) * 0.13
      }
    }

    // Avoid oncoming cars.
    for (const v of w.vehicles) {
      if (!v.alive) continue
      const dx = ped.x - v.x
      const dz = ped.z - v.z
      const dd = Math.hypot(dx, dz)
      if (dd > 7 || dd < 0.001) continue
      const closing = (v.vx * -dx + v.vz * -dz) / dd
      if (closing > 3) {
        desiredHeading = Math.atan2(dx, dz)
        desiredSpeed = Math.max(desiredSpeed, 6.2)
        ped.state = ped.hostile || ped.isCop ? ped.state : 'flee'
        ped.alertT = Math.max(ped.alertT, 1.4)
      }
      // Run over.
      const def = VEHICLES[v.def]
      if (dd < def.wid * 0.6 + 0.4 && Math.abs(v.speed) > 3) {
        damagePed(w, ped, Math.abs(v.speed) * 9, v.occupant === 'player',
          v.vx / (Math.abs(v.speed) || 1), v.vz / (Math.abs(v.speed) || 1))
        ped.vx = v.vx * 0.55
        ped.vz = v.vz * 0.55
      }
    }

    const turn = angleDiff(desiredHeading, ped.heading)
    ped.heading += clamp(turn, -7 * dt, 7 * dt)
    ped.speed += (desiredSpeed - ped.speed) * Math.min(1, dt * 6)

    const mx = Math.sin(ped.heading) * ped.speed
    const mz = Math.cos(ped.heading) * ped.speed
    ped.x += mx * dt
    ped.z += mz * dt
    ped.vx = mx
    ped.vz = mz

    const res = resolveCircle(w.city, ped.x, ped.z, 0.36)
    if (res.hit) {
      ped.x = res.x
      ped.z = res.z
      ped.heading += 1.6 * dt * (ped.id % 2 ? 1 : -1)
    }

    ped.anim += Math.abs(ped.speed) * dt * 1.75
  }

  if (count < TARGET_PEDS && Math.random() < 0.6) spawnPed(w)
}
