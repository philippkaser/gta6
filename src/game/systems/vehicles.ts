import { VEHICLES, domainOf } from '../defs'
import { resolveCircle } from './collision'
import { overWater } from '../world/city'
import { forwardX, forwardZ, rightX, rightZ, steerToYawRate } from '../heading'
import { seaLevelAt } from '../world/water'
import { spawnParticle, spawnSkid, type Vehicle, type World } from '../world/runtime'
import { GRAVITY } from '../config'
import { sfx } from '../audio'

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

export function vehicleForward(v: Vehicle): [number, number] {
  return [forwardX(v.heading), forwardZ(v.heading)]
}

export function vehicleSpeedKph(v: Vehicle) {
  return Math.abs(v.speed) * 3.6
}

/** Arcade bicycle model with explicit lateral slip so the cars can drift. */
export function stepVehicle(w: World, v: Vehicle, dt: number) {
  const def = VEHICLES[v.def]
  const fx = forwardX(v.heading)
  const fz = forwardZ(v.heading)
  const rx = rightX(v.heading)
  const rz = rightZ(v.heading)

  let vf = v.vx * fx + v.vz * fz
  let vr = v.vx * rx + v.vz * rz

  const airborne = v.y > 0.02
  const wrecked = v.exploded

  // ---- longitudinal
  if (!airborne && !wrecked) {
    const throttle = clamp(v.throttle, -1, 1)
    const topFwd = def.topSpeed
    const topRev = 13
    if (throttle > 0) {
      if (vf < -0.4) vf += def.brake * throttle * dt
      else vf += def.power * throttle * (1 - clamp(vf / topFwd, 0, 1)) * dt
    } else if (throttle < 0) {
      if (vf > 0.4) vf += def.brake * throttle * dt
      else vf += def.power * 0.42 * throttle * (1 - clamp(-vf / topRev, 0, 1)) * dt
    }
    if (v.braking > 0) {
      const d = Math.min(Math.abs(vf), def.brake * v.braking * dt)
      vf -= Math.sign(vf) * d
    }
    // Rolling resistance + aero drag.
    vf -= vf * 0.55 * dt
    vf -= vf * Math.abs(vf) * 0.0016 * dt * 60
  } else if (wrecked) {
    vf -= vf * 1.6 * dt
  }

  // ---- steering (bicycle model)
  const speedFactor = 1 - 0.58 * clamp(Math.abs(vf) / def.topSpeed, 0, 1)
  const steerMax = 0.66 * speedFactor
  const target = clamp(v.steer, -1, 1) * steerMax
  v.wheelAngle += (target - v.wheelAngle) * Math.min(1, dt * 9)

  let yawRate = 0
  if (!airborne) {
    const wheelbase = def.len * 0.62
    yawRate = steerToYawRate((vf / wheelbase) * Math.tan(v.wheelAngle))
    if (v.handbrake) yawRate *= 1.35
    v.heading += yawRate * dt
  }

  // ---- lateral grip / slip
  const grip = (v.handbrake ? def.grip * 0.2 : def.grip) * (airborne ? 0.05 : 1)
  const slipBefore = vr
  vr -= vr * Math.min(1, grip * dt)
  const slip = Math.abs(slipBefore)

  // Rubber on the road: laid at a fixed spacing so the trail is even at any speed.
  const lockedUp = v.handbrake && Math.abs(vf) > 3
  const skidding = !airborne && !wrecked && (slip > 2.6 || lockedUp)
  if (skidding) {
    v.skidDist += Math.abs(vf) * dt
    if (v.skidDist > 0.34) {
      v.skidDist = 0
      const strength = Math.min(1, (lockedUp ? 0.55 : 0) + slip * 0.16)
      const inset = def.wid * 0.36
      for (const side of [1, -1]) {
        spawnSkid(
          w,
          v.x - fx * def.len * 0.3 + rx * inset * side,
          v.z - fz * def.len * 0.3 + rz * inset * side,
          v.heading,
          def.wid * 0.2,
          strength,
        )
      }
    }
  } else v.skidDist = 0

  if (slip > 3.4 && !airborne && Math.random() < slip * 0.05) {
    const bx = v.x - fx * def.len * 0.35
    const bz = v.z - fz * def.len * 0.35
    spawnParticle(w, bx + (Math.random() - 0.5) * 2, 0.12, bz + (Math.random() - 0.5) * 2,
      (Math.random() - 0.5) * 1.2, 0.5 + Math.random(), (Math.random() - 0.5) * 1.2,
      1.1 + Math.random() * 0.6, 0.7, 1, 0.62, 0.6, 0.58, 1.4, 0.2)
  }

  v.vx = fx * vf + rx * vr
  v.vz = fz * vf + rz * vr
  v.speed = vf

  // ---- integrate
  v.x += v.vx * dt
  v.z += v.vz * dt
  if (airborne || v.vy > 0) {
    v.vy -= GRAVITY * dt
    v.y += v.vy * dt
    if (v.y <= 0) {
      if (v.vy < -9) {
        damageVehicle(w, v, Math.abs(v.vy) * 5)
        w.cam.shake = Math.min(1.4, w.cam.shake + 0.25)
      }
      v.y = 0
      v.vy = 0
    }
  }

  // ---- static collision, sampled at both axles
  const halfW = def.wid * 0.52
  for (let axle = 0; axle < 2; axle++) {
    const off = axle === 0 ? def.len * 0.3 : -def.len * 0.3
    const px = v.x + fx * off
    const pz = v.z + fz * off
    const p = resolveCircle(w.city, px, pz, halfW)
    if (!p.hit) continue
    v.x += p.x - px
    v.z += p.z - pz
    const vn = v.vx * p.nx + v.vz * p.nz
    if (vn < 0) {
      v.vx -= vn * p.nx * 1.35
      v.vz -= vn * p.nz * 1.35
      const impact = Math.abs(vn)
      if (impact > 3.5) {
        damageVehicle(w, v, impact * impact * 0.55)
        if (v.occupant === 'player' || Math.hypot(v.x - w.player.x, v.z - w.player.z) < 55) sfx.crash(impact)
        if (v.occupant === 'player') w.cam.shake = Math.min(1.5, w.cam.shake + impact * 0.045)
        for (let k = 0; k < Math.min(9, impact | 0); k++) {
          spawnParticle(w, px, 0.7 + Math.random(), pz,
            p.nx * 3 + (Math.random() - 0.5) * 4, 2 + Math.random() * 3, p.nz * 3 + (Math.random() - 0.5) * 4,
            0.4 + Math.random() * 0.3, 0.12, 0, 1, 0.82, 0.4, 3, 12)
        }
      }
      v.speed *= 0.42
    }
  }

  v.wheelSpin += (vf / def.wheelR) * dt

  // Chassis attitude sells the weight transfer.
  // Lean out of the corner: the body rolls away from the direction of turn.
  const targetRoll = clamp(-yawRate * vf * 0.018 + vr * 0.008, -0.22, 0.22)
  const targetPitch = clamp((v.throttle * 0.02 - v.braking * 0.035) * Math.min(1, Math.abs(vf) / 12), -0.06, 0.05)
  v.roll += (targetRoll - v.roll) * Math.min(1, dt * 8)
  v.pitch += (targetPitch - v.pitch) * Math.min(1, dt * 8)

  if (v.burning > 0) {
    v.burning -= dt
    v.health -= dt * 26
    if (Math.random() < 0.7) {
      spawnParticle(w, v.x + (Math.random() - 0.5) * 1.6, 0.9 + Math.random(), v.z + (Math.random() - 0.5) * 2.6,
        (Math.random() - 0.5) * 1.4, 1.6 + Math.random() * 2, (Math.random() - 0.5) * 1.4,
        0.8 + Math.random() * 0.5, 0.9, 2, 1, 0.55, 0.16, 1.2, 1.4)
    }
    if (v.health <= 0 && !v.exploded) explodeVehicle(w, v)
  }
}

/** Elastic-ish separation between two moving cars. */
export function collideVehicles(w: World, a: Vehicle, b: Vehicle) {
  const da = VEHICLES[a.def]
  const db = VEHICLES[b.def]
  const ra = da.len * 0.36
  const rb = db.len * 0.36
  const dx = b.x - a.x
  const dz = b.z - a.z
  const d2 = dx * dx + dz * dz
  const rr = ra + rb
  if (d2 > rr * rr || d2 < 1e-6) return
  const d = Math.sqrt(d2)
  const nx = dx / d
  const nz = dz / d
  const overlap = rr - d
  const ma = da.mass
  const mb = db.mass
  const total = ma + mb
  a.x -= nx * overlap * (mb / total)
  a.z -= nz * overlap * (mb / total)
  b.x += nx * overlap * (ma / total)
  b.z += nz * overlap * (ma / total)

  const rvx = b.vx - a.vx
  const rvz = b.vz - a.vz
  const vn = rvx * nx + rvz * nz
  if (vn > 0) return
  const j = (-(1 + 0.25) * vn) / (1 / ma + 1 / mb)
  a.vx -= (j * nx) / ma
  a.vz -= (j * nz) / ma
  b.vx += (j * nx) / mb
  b.vz += (j * nz) / mb

  const impact = Math.abs(vn)
  if (impact > 2.6) {
    if (Math.hypot(a.x - w.player.x, a.z - w.player.z) < 60) sfx.crash(impact)
    damageVehicle(w, a, impact * impact * 0.3 * (mb / total) * 2)
    damageVehicle(w, b, impact * impact * 0.3 * (ma / total) * 2)
    const cx = a.x + nx * ra
    const cz = a.z + nz * ra
    for (let k = 0; k < Math.min(12, (impact * 1.4) | 0); k++) {
      spawnParticle(w, cx, 0.8 + Math.random() * 0.6, cz,
        (Math.random() - 0.5) * 6, 1.5 + Math.random() * 4, (Math.random() - 0.5) * 6,
        0.45 + Math.random() * 0.4, 0.11, 0, 1, 0.85, 0.45, 3, 13)
    }
    if (a.occupant === 'player' || b.occupant === 'player') {
      w.cam.shake = Math.min(1.5, w.cam.shake + impact * 0.05)
    }
  }
}

export function damageVehicle(w: World, v: Vehicle, amount: number) {
  if (v.exploded) return
  v.health -= amount
  if (v.health < VEHICLES[v.def].health * 0.28 && v.burning <= 0) v.burning = 9 + Math.random() * 6
  if (v.health <= 0) explodeVehicle(w, v)
}

export function explodeVehicle(w: World, v: Vehicle) {
  if (v.exploded) return
  v.exploded = true
  v.burning = 0
  v.health = 0
  w.stats.vehiclesDestroyed++
  sfx.explosion(Math.hypot(v.x - w.player.x, v.z - w.player.z))

  for (const e of w.explosions) {
    if (e.t >= 0) continue
    e.x = v.x
    e.y = 1.1
    e.z = v.z
    e.t = 0
    e.power = 1
    break
  }

  for (let k = 0; k < 46; k++) {
    const a = Math.random() * Math.PI * 2
    const s = 4 + Math.random() * 16
    spawnParticle(w, v.x, 0.9, v.z, Math.cos(a) * s, 3 + Math.random() * 12, Math.sin(a) * s,
      0.7 + Math.random() * 0.8, 0.5 + Math.random() * 0.9, 2, 1, 0.6 + Math.random() * 0.3, 0.15, 1.5, 5)
  }
  for (let k = 0; k < 26; k++) {
    const a = Math.random() * Math.PI * 2
    spawnParticle(w, v.x, 1.2, v.z, Math.cos(a) * 3, 2 + Math.random() * 5, Math.sin(a) * 3,
      2.2 + Math.random() * 2, 1.6 + Math.random() * 2.4, 1, 0.22, 0.22, 0.24, 0.7, -0.6)
  }
  for (let k = 0; k < 18; k++) {
    const a = Math.random() * Math.PI * 2
    const s = 5 + Math.random() * 14
    spawnParticle(w, v.x, 1, v.z, Math.cos(a) * s, 5 + Math.random() * 11, Math.sin(a) * s,
      1.6 + Math.random(), 0.3, 4, 0.3, 0.3, 0.32, 1.1, 16)
  }

  v.vy = 7 + Math.random() * 4
  v.y = 0.05

  // Chain reactions and blast damage.
  for (const o of w.vehicles) {
    if (!o.alive || o === v || o.exploded) continue
    const d = Math.hypot(o.x - v.x, o.z - v.z)
    if (d < 13) {
      const f = 1 - d / 13
      damageVehicle(w, o, 420 * f)
      o.vx += ((o.x - v.x) / (d || 1)) * 14 * f
      o.vz += ((o.z - v.z) / (d || 1)) * 14 * f
      o.vy += 5 * f
    }
  }
}

/* ------------------------------------------------------------------ flight */

/**
 * Arcade rotorcraft. Collective sets climb, nose pitch converts to forward
 * thrust, yaw is direct. Buildings are only solid above the current altitude,
 * so flying over the city works with the same footprint collision the cars use.
 */
export function stepAircraft(w: World, v: Vehicle, dt: number) {
  const def = VEHICLES[v.def]
  const grounded = v.y <= 0.05

  if (v.exploded) {
    // Autorotate into the ground, hard.
    v.vy -= GRAVITY * dt
    v.y = Math.max(0, v.y + v.vy * dt)
    v.x += v.vx * dt
    v.z += v.vz * dt
    v.heading += dt * 3.4
    v.roll += dt * 1.6
    v.rotor += dt * 6
    if (v.y <= 0) explodeVehicle(w, v)
    return
  }

  // Collective: 0.5 hovers, the extremes climb and sink.
  const lift = (v.collective - 0.5) * 2 * def.power
  v.vy += lift * dt
  v.vy -= v.vy * 1.6 * dt
  if (grounded && lift <= 0) v.vy = Math.max(0, v.vy)

  // Nose attitude drives translation.
  const targetPitch = clamp(-v.throttle, -1, 1) * 0.42
  const targetRoll = clamp(-v.steer, -1, 1) * 0.46
  v.pitch += (targetPitch - v.pitch) * Math.min(1, dt * 2.6)
  v.roll += (targetRoll - v.roll) * Math.min(1, dt * 2.6)

  if (!grounded) {
    v.heading += steerToYawRate(v.steer) * def.grip * dt
    const thrust = -Math.sin(v.pitch) * def.power * 1.5
    v.vx += Math.sin(v.heading) * thrust * dt
    v.vz += Math.cos(v.heading) * thrust * dt
    // Bank slip gives a little lateral drift, which reads as real flying.
    v.vx += rightX(v.heading) * Math.sin(v.roll) * def.power * 0.35 * dt
    v.vz += rightZ(v.heading) * Math.sin(v.roll) * def.power * 0.35 * dt
  }

  const drag = grounded ? 2.6 : 0.34
  v.vx -= v.vx * drag * dt
  v.vz -= v.vz * drag * dt

  const speed = Math.hypot(v.vx, v.vz)
  if (speed > def.topSpeed) {
    const k = def.topSpeed / speed
    v.vx *= k
    v.vz *= k
  }

  v.x += v.vx * dt
  v.y += v.vy * dt
  v.z += v.vz * dt
  v.speed = v.vx * Math.sin(v.heading) + v.vz * Math.cos(v.heading)
  v.rotor += dt * (grounded && v.collective < 0.52 ? 14 : 34)

  if (v.y <= 0) {
    v.y = 0
    if (v.vy < -7) damageVehicle(w, v, Math.abs(v.vy) * 26)
    v.vy = 0
    v.pitch *= 0.5
    v.roll *= 0.5
  }

  // Only buildings taller than us are in the way.
  const p = resolveCircle(w.city, v.x, v.z, def.wid * 0.9, v.y + def.hgt * 0.5)
  if (p.hit) {
    v.x = p.x
    v.z = p.z
    const vn = v.vx * p.nx + v.vz * p.nz
    if (vn < 0) {
      damageVehicle(w, v, Math.abs(vn) * 34)
      v.vx -= vn * p.nx * 1.4
      v.vz -= vn * p.nz * 1.4
      if (v.occupant === 'player') w.cam.shake = Math.min(1.6, w.cam.shake + 0.5)
    }
  }

  if (v.burning > 0) {
    v.burning -= dt
    v.health -= dt * 30
    spawnParticle(w, v.x, v.y + 1, v.z, (Math.random() - 0.5) * 2, 1.4, (Math.random() - 0.5) * 2,
      1.1, 1.1, 1, 0.24, 0.24, 0.26, 0.8, -0.5)
    if (v.health <= 0 && !v.exploded) explodeVehicle(w, v)
  }
}

/* -------------------------------------------------------------------- boat */

/** Boats ride the wave field and bog down the moment they touch land. */
export function stepBoat(w: World, v: Vehicle, dt: number) {
  const def = VEHICLES[v.def]
  const afloat = overWater(w.city, v.x, v.z)

  const fx = forwardX(v.heading)
  const fz = forwardZ(v.heading)
  let vf = v.vx * fx + v.vz * fz

  if (afloat && !v.exploded) {
    vf += clamp(v.throttle, -1, 1) * def.power * (1 - clamp(Math.abs(vf) / def.topSpeed, 0, 1)) * dt
    if (v.braking > 0) vf -= Math.sign(vf) * Math.min(Math.abs(vf), def.brake * v.braking * dt)
    // Hulls turn with water flowing over the rudder, so only under way.
    v.heading += steerToYawRate(v.steer) * def.grip * clamp(Math.abs(vf) / 9, 0, 1) * dt
  }

  vf -= vf * (afloat ? 0.55 : 5.5) * dt
  v.speed = vf

  // Hulls slide sideways far more than tyres do.
  const rx = rightX(v.heading)
  const rz = rightZ(v.heading)
  let vr = v.vx * rx + v.vz * rz
  vr -= vr * 1.5 * dt

  v.vx = fx * vf + rx * vr
  v.vz = fz * vf + rz * vr
  v.x += v.vx * dt
  v.z += v.vz * dt

  v.y = seaLevelAt(v.x, v.z, w.time, w.weather) + def.hgt * 0.15
  // Ride the wave slope instead of sitting flat on it.
  const ahead = seaLevelAt(v.x + fx * def.len * 0.5, v.z + fz * def.len * 0.5, w.time, w.weather)
  const behind = seaLevelAt(v.x - fx * def.len * 0.5, v.z - fz * def.len * 0.5, w.time, w.weather)
  v.pitch += (Math.atan2(behind - ahead, def.len) - v.pitch) * Math.min(1, dt * 4)
  const port = seaLevelAt(v.x + rx * def.wid * 0.5, v.z + rz * def.wid * 0.5, w.time, w.weather)
  const starboard = seaLevelAt(v.x - rx * def.wid * 0.5, v.z - rz * def.wid * 0.5, w.time, w.weather)
  v.roll += (Math.atan2(port - starboard, def.wid) - v.roll) * Math.min(1, dt * 4)

  if (afloat && Math.abs(vf) > 3 && Math.random() < Math.abs(vf) * 0.06) {
    const wake = 0.6 + Math.random() * 0.5
    spawnParticle(w, v.x - fx * def.len * 0.5, v.y, v.z - fz * def.len * 0.5,
      (Math.random() - 0.5) * 2 - fx * 1.5, 0.7 + Math.random(), (Math.random() - 0.5) * 2 - fz * 1.5,
      wake, 0.5 + Math.random() * 0.5, 1, 0.86, 0.92, 0.98, 1.4, 1.2)
  }

  const p = resolveCircle(w.city, v.x, v.z, def.wid * 0.55)
  if (p.hit) {
    v.x = p.x
    v.z = p.z
    const vn = v.vx * p.nx + v.vz * p.nz
    if (vn < 0) {
      damageVehicle(w, v, Math.abs(vn) * 12)
      v.vx -= vn * p.nx * 1.2
      v.vz -= vn * p.nz * 1.2
    }
  }

  if (v.burning > 0) {
    v.burning -= dt
    v.health -= dt * 26
    if (v.health <= 0 && !v.exploded) explodeVehicle(w, v)
  }
}

/** Dispatch a vehicle to the physics model its domain calls for. */
export function stepVehicleAny(w: World, v: Vehicle, dt: number) {
  switch (domainOf(VEHICLES[v.def])) {
    case 'air':
      stepAircraft(w, v, dt)
      break
    case 'water':
      stepBoat(w, v, dt)
      break
    default:
      stepVehicle(w, v, dt)
  }
}
