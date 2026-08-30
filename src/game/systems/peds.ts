import { D, ROAD } from '../config'
import { VEHICLES } from '../defs'
import { districtAt } from '../world/city'
import {
  FOE_NONE, FOE_PLAYER, Faction, factionsHostile, freePed, spawnParticle, spawnTracer,
  type Ped, type World,
} from '../world/runtime'
import { hasLineOfSight, raycastAll, resolveCircle } from './collision'
import { scatterTraffic } from './traffic'

const SIDEWALK_OFF = ROAD / 2 - 1.7

/** Which crew claims which part of town. */
const TURF: Record<number, number> = {
  [D.COMMERCIAL]: Faction.GangRed,
  [D.INDUSTRIAL]: Faction.GangBlue,
  [D.RESIDENTIAL]: Faction.GangGold,
}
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
  w: World,
  x?: number,
  z?: number,
  opts?: { hostile?: boolean; cop?: boolean; mission?: boolean; faction?: number },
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

  // Faction: explicit, else police/mission-enemy, else a chance of local crew.
  let faction = opts?.faction
  if (faction === undefined) {
    if (slot.isCop) faction = Faction.Police
    else if (slot.hostile) faction = Faction.Enemy
    else {
      const turf = TURF[districtAt(w.city, slot.x, slot.z)]
      faction = turf !== undefined && Math.random() < 0.17 ? turf : Faction.Civilian
    }
  }
  slot.faction = faction
  slot.armed = faction !== Faction.Civilian
  slot.foe = FOE_NONE
  slot.retarget = Math.random() * 0.6
  slot.fireCd = 0.6 + Math.random()
  slot.alertT = 0
  slot.deadT = 0
  slot.fallen = 0
  slot.scale = 0.93 + Math.random() * 0.14
  if (slot.faction === Faction.Police) slot.outfit = 10
  else if (slot.faction === Faction.Enemy) slot.outfit = 11
  else if (slot.faction === Faction.GangRed) slot.outfit = 12
  else if (slot.faction === Faction.GangBlue) slot.outfit = 13
  else if (slot.faction === Faction.GangGold) slot.outfit = 14
  if (from < 0) {
    // Placed explicitly (mission spawns) — attach to the nearest walk edge lazily.
    slot.blockX = -1
    slot.blockZ = -1
  }
  return slot
}

export function damagePed(w: World, ped: Ped, amount: number, fromPlayer: boolean, dirX = 0, dirZ = 0) {
  if (fromPlayer && ped.faction !== Faction.Civilian && ped.faction !== Faction.Police) {
    // Shooting a crew makes the whole crew take it personally.
    w.gangAnger[ped.faction] = Math.min(60, w.gangAnger[ped.faction] + 18)
  }
  if (ped.state === 'dead') return
  ped.health -= amount
  ped.alertT = 8
  for (let k = 0; k < 5; k++) {
    spawnParticle(w, ped.x, 1.1 + Math.random() * 0.5, ped.z,
      dirX * 2 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, dirZ * 2 + (Math.random() - 0.5) * 3,
      0.5, 0.09, 3, 0.62, 0.05, 0.08, 3, 9)
  }
  if (ped.state !== 'combat') ped.state = ped.armed ? 'combat' : 'flee'
  if (ped.armed && ped.foe === FOE_NONE && fromPlayer) ped.foe = FOE_PLAYER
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

/** Fire one round from `ped` at a world point; resolves hits on peds and player. */
function pedFireAt(w: World, ped: Ped, ex: number, ey: number, ez: number, atPlayer: boolean) {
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
  panic(w, ped.x, ped.z, 26)

  if (hit.ped && hit.ped.id !== ped.id) {
    // Friendly fire is possible, which is exactly how a firefight should read.
    damagePed(w, hit.ped, ped.isCop ? 26 : 20, false, dx, dz)
    return
  }

  if (!atPlayer) return

  const p = w.player
  const toX = ex - ox
  const toY = ey - oy
  const toZ = ez - oz
  const along = toX * dx + toY * dy + toZ * dz
  if (along <= 0 || along > len + 1) return
  const cx = ox + dx * along - ex
  const cy = oy + dy * along - ey
  const cz = oz + dz * along - ez
  const radius = p.inVehicle >= 0 ? 1.3 : 0.55
  if (Math.hypot(cx, cy, cz) < radius && (!hit.hit || hit.t > len - 1.2)) {
    damagePlayer(w, ped.isCop ? 9 : 7)
  }
}

/** Is this ped currently willing to shoot the player? */
function wantsPlayer(w: World, ped: Ped): boolean {
  switch (ped.faction) {
    case Faction.Police:
      return w.wanted > 0
    case Faction.Enemy:
      return true
    case Faction.Civilian:
      return false
    default:
      return w.gangAnger[ped.faction] > 0
  }
}

/** Nearest thing this ped is willing to shoot, as a foe handle. */
function acquireTarget(w: World, ped: Ped): number {
  const p = w.player
  let best = FOE_NONE
  let bestD = ped.isCop ? 46 : 40

  if (wantsPlayer(w, ped)) {
    const d = Math.hypot(p.x - ped.x, p.z - ped.z)
    if (d < bestD && hasLineOfSight(w, ped.x, 1.4, ped.z, p.x, p.y + 1.2, p.z)) {
      best = FOE_PLAYER
      bestD = d
    }
  }

  for (const other of w.peds) {
    if (!other.alive || other.state === 'dead' || other.id === ped.id) continue
    if (!factionsHostile(ped.faction, other.faction)) continue
    const d = Math.hypot(other.x - ped.x, other.z - ped.z)
    if (d >= bestD) continue
    if (!hasLineOfSight(w, ped.x, 1.4, ped.z, other.x, 1.4, other.z)) continue
    best = other.id
    bestD = d
  }
  return best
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

  for (let f = 0; f < w.gangAnger.length; f++) {
    if (w.gangAnger[f] > 0) w.gangAnger[f] = Math.max(0, w.gangAnger[f] - dt)
  }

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

    if (ped.armed) {
      // Re-acquire on a stagger so a hundred peds never scan in the same frame.
      ped.retarget -= dt
      if (ped.retarget <= 0) {
        ped.retarget = 0.5 + Math.random() * 0.4
        ped.foe = acquireTarget(w, ped)
      }

      let tx = 0
      let tz = 0
      let ty = 1.3
      let valid = false
      if (ped.foe === FOE_PLAYER) {
        tx = p.x
        tz = p.z
        ty = p.inVehicle >= 0 ? 1 : 1.3
        valid = p.dead <= 0
      } else if (ped.foe >= 0) {
        const other = w.peds[ped.foe]
        if (other && other.alive && other.state !== 'dead') {
          tx = other.x
          tz = other.z
          ty = 1.25
          valid = true
        } else ped.foe = FOE_NONE
      }

      if (valid) {
        const td = Math.hypot(tx - ped.x, tz - ped.z)
        ped.state = 'combat'
        desiredHeading = Math.atan2(tx - ped.x, tz - ped.z)
        desiredSpeed = td > 14 ? 5.2 : td > 9 ? 3 : td < 5 ? -1.6 : 0
        if (td < 40 && hasLineOfSight(w, ped.x, 1.4, ped.z, tx, ty, tz)) {
          ped.fireCd -= dt
          if (ped.fireCd <= 0) {
            pedFireAt(w, ped, tx, ty, tz, ped.foe === FOE_PLAYER)
            ped.fireCd = ped.isCop ? 0.34 + Math.random() * 0.4 : 0.45 + Math.random() * 0.55
          }
        }
      } else if (ped.mission && wantsPlayer(w, ped) && d < 130) {
        // Mission enemies close the distance even without a clear line.
        ped.state = 'combat'
        desiredHeading = Math.atan2(p.x - ped.x, p.z - ped.z)
        desiredSpeed = 5.4
      } else if (ped.state === 'combat') {
        ped.state = 'walk'
      }
    }

    if (!ped.armed && ped.state === 'flee' && ped.alertT > 0) {
      const away = Math.atan2(ped.x - p.x, ped.z - p.z)
      desiredHeading = away
      desiredSpeed = 6.4
    } else if (!ped.armed && ped.state === 'flee') {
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
