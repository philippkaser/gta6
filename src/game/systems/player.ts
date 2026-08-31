import { GRAVITY, PLAYER } from '../config'
import { VEHICLES, WEAPONS, domainOf } from '../defs'
import { input, keyPressed } from '../input'
import { forwardX, forwardZ, rightX, rightZ } from '../heading'
import { resolveCircle, rayCity } from './collision'
import { settleRecoil, updateWeapon } from './combat'
import { stepVehicleAny } from './vehicles'
import { damagePlayer } from './peds'
import { engineStart, engineStop, engineUpdate, sfx, sirenSet, sirenUpdate } from '../audio'
import type { World } from '../world/runtime'

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
function angleDiff(a: number, b: number) {
  let d = a - b
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

let footTimer = 0
let bustTimer = 0
let hornTimer = 0

export interface PlayerEvents {
  onEnterVehicle?: (name: string) => void
  onExitVehicle?: () => void
  onBusted?: () => void
  onDied?: () => void
  onPickup?: (kind: string, value: number, tag: string) => void
}

export function nearestEnterableVehicle(w: World, maxDist = 4.6) {
  const p = w.player
  let best = -1
  let bestD = maxDist
  for (const v of w.vehicles) {
    if (!v.alive || v.exploded || v.occupant === 'player') continue
    const d = Math.hypot(v.x - p.x, v.z - p.z) - VEHICLES[v.def].len * 0.3
    if (d < bestD) {
      bestD = d
      best = v.id
    }
  }
  return best
}

export function enterVehicle(w: World, id: number, ev?: PlayerEvents) {
  const v = w.vehicles[id]
  if (!v || !v.alive) return
  const p = w.player
  // Anyone already inside gets thrown out.
  if (v.occupant === 'ai' || v.occupant === 'cop') {
    for (const ped of w.peds) {
      if (ped.alive && ped.mission && Math.hypot(ped.x - v.x, ped.z - v.z) < 3) ped.state = 'flee'
    }
  }
  v.occupant = 'player'
  v.from = -1
  v.to = -1
  v.fleeing = false
  v.chasing = false
  p.inVehicle = id
  p.vx = 0
  p.vz = 0
  p.vy = 0
  engineStart()
  ev?.onEnterVehicle?.(VEHICLES[v.def].name)
}

export function exitVehicle(w: World, ev?: PlayerEvents) {
  const p = w.player
  const v = w.vehicles[p.inVehicle]
  if (!v) return
  // Step out on the kerb side, which is the driver's right in right-hand traffic.
  const off = VEHICLES[v.def].wid * 0.5 + 0.9
  let px = v.x + rightX(v.heading) * off
  let pz = v.z + rightZ(v.heading) * off
  const res = resolveCircle(w.city, px, pz, PLAYER.radius)
  px = res.x
  pz = res.z
  p.x = px
  p.z = pz
  p.y = 0
  p.vx = v.vx * 0.35
  p.vz = v.vz * 0.35
  p.heading = v.heading
  p.inVehicle = -1
  v.occupant = 'none'
  v.throttle = 0
  v.braking = 1
  engineStop()
  sirenSet(false)
  ev?.onExitVehicle?.()
}

function updateCamera(w: World, dt: number) {
  const cam = w.cam
  const p = w.player

  cam.yaw -= input.lookX
  cam.pitch = clamp(cam.pitch - input.lookY, -1.15, 1.05)
  settleRecoil(w, dt)
  while (cam.yaw > Math.PI) cam.yaw -= Math.PI * 2
  while (cam.yaw < -Math.PI) cam.yaw += Math.PI * 2

  const driving = p.inVehicle >= 0
  const v = driving ? w.vehicles[p.inVehicle] : null
  const def = v ? VEHICLES[v.def] : null

  const flying = !!def && domainOf(def) === 'air'
  let targetDist = driving ? (flying ? 13 : 6.4) + (def ? def.len * 0.55 : 0) : p.aiming ? 2.6 : 5.9
  if (driving && v) targetDist += Math.min(3.4, Math.abs(v.speed) * 0.085)
  cam.dist += (targetDist - cam.dist) * Math.min(1, dt * 5)

  const tx = driving && v ? v.x : p.x
  const ty = driving && v ? v.y + (flying ? 2.6 : 1.5) : p.y + (p.crouching ? 1.1 : 1.55)
  const tz = driving && v ? v.z : p.z

  const cp = Math.cos(cam.pitch)
  const fx = Math.sin(cam.yaw) * cp
  const fy = Math.sin(cam.pitch)
  const fz = Math.cos(cam.yaw) * cp

  let dist = cam.dist
  // Pull the camera in when the wall behind the player is close.
  const back = rayCity(w.city, tx, ty, tz, -fx, -fy, -fz, dist + 0.6)
  if (back.hit) dist = Math.max(1.2, back.t - 0.5)

  // Over the right shoulder when aiming, the way third-person shooters do it.
  const shoulder = p.aiming && !driving ? 0.75 : 0
  const desiredX = tx - fx * dist + rightX(cam.yaw) * shoulder
  const desiredY = Math.max(0.7, ty - fy * dist + (driving ? 0.5 : 0.6))
  const desiredZ = tz - fz * dist + rightZ(cam.yaw) * shoulder

  const lerp = driving ? Math.min(1, dt * 12) : 1
  cam.x += (desiredX - cam.x) * lerp
  cam.y += (desiredY - cam.y) * lerp
  cam.z += (desiredZ - cam.z) * lerp

  cam.shake = Math.max(0, cam.shake - dt * 2.4)

  const speed = driving && v ? Math.abs(v.speed) : Math.hypot(p.vx, p.vz)
  const targetFov = (p.aiming && !driving ? 46 : 68) + Math.min(20, speed * 0.42)
  cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 3.5)
}

function collectPickups(w: World, ev?: PlayerEvents) {
  const p = w.player
  let collected = false
  for (const pu of w.pickups) {
    if (!pu.alive) continue
    if (Math.hypot(pu.x - p.x, pu.z - p.z) > 2.2) continue
    pu.alive = false
    collected = true
    switch (pu.kind) {
      case 'health':
        p.health = Math.min(PLAYER.maxHealth, p.health + pu.value)
        sfx.pickup(0)
        break
      case 'armor':
        p.armor = Math.min(PLAYER.maxArmor, p.armor + pu.value)
        sfx.pickup(1)
        break
      case 'ammo':
        for (let i = 2; i < p.ammo.length; i++) if (p.owned[i]) p.ammo[i] += 40
        sfx.pickup(1)
        break
      case 'cash':
        sfx.cash()
        break
      case 'weapon': {
        const idx = pu.value
        p.owned[idx] = true
        p.ammo[idx] += WEAPONS[idx].clip * 4
        if (p.clip[idx] <= 0) p.clip[idx] = WEAPONS[idx].clip
        p.weapon = idx
        sfx.pickup(1)
        break
      }
      default:
        sfx.pickup(1)
    }
    ev?.onPickup?.(pu.kind, pu.value, pu.tag)
  }
  // Only compact when something actually went; this runs every sub-step and the
  // allocation was pure garbage for the collector to chase.
  if (collected) w.pickups = w.pickups.filter((x) => x.alive)
}

function handleWeaponSwitch(w: World) {
  const p = w.player
  const digits = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0']
  for (let i = 0; i < digits.length; i++) {
    if (keyPressed(digits[i]) && p.owned[i]) {
      p.weapon = i
      p.reloadT = 0
      sfx.uiMove()
    }
  }
  const cycle = (dir: number) => {
    for (let k = 1; k <= WEAPONS.length; k++) {
      const idx = (p.weapon + dir * k + WEAPONS.length * 2) % WEAPONS.length
      if (p.owned[idx]) {
        p.weapon = idx
        p.reloadT = 0
        sfx.uiMove()
        return
      }
    }
  }
  if (keyPressed('KeyQ')) cycle(-1)
  if (keyPressed('KeyE')) cycle(1)
  if (input.wheelDelta) cycle(input.wheelDelta > 0 ? 1 : -1)
}

/** Free-roaming camera for photo mode; the world keeps running behind it. */
function updateFreeCam(w: World, dt: number) {
  const cam = w.cam
  cam.yaw -= input.lookX
  cam.pitch = clamp(cam.pitch - input.lookY, -1.5, 1.5)

  const speed = (input.sprint ? 48 : 16) * dt
  const fx = forwardX(cam.yaw) * Math.cos(cam.pitch)
  const fy = Math.sin(cam.pitch)
  const fz = forwardZ(cam.yaw) * Math.cos(cam.pitch)

  cam.x += fx * input.forward * speed + rightX(cam.yaw) * input.right * speed
  cam.y += fy * input.forward * speed + ((input.jump ? 1 : 0) - (input.crouch ? 1 : 0)) * speed
  cam.z += fz * input.forward * speed + rightZ(cam.yaw) * input.right * speed
  cam.y = Math.max(0.4, Math.min(400, cam.y))
  cam.shake = 0
  cam.dist = 0
}

export function updatePlayer(w: World, dt: number, ev?: PlayerEvents) {
  const p = w.player

  if (w.freeCam) {
    updateFreeCam(w, dt)
    return
  }

  // Death is detected here and nowhere else, before any early return, so dying
  // in a vehicle or to a hazard respawns exactly like dying on foot.
  if (p.health <= 0 && p.dead <= 0) {
    p.health = 0
    p.dead = 0.001
    if (p.inVehicle >= 0) exitVehicle(w, ev)
    ev?.onDied?.()
  }

  if (p.dead > 0) {
    p.dead += dt
    updateCamera(w, dt)
    return
  }

  p.invuln = Math.max(0, p.invuln - dt)
  handleWeaponSwitch(w)

  // Passive regeneration once out of combat for a beat.
  if (w.time - p.lastDamageT > 6 && p.health < PLAYER.maxHealth) {
    p.health = Math.min(PLAYER.maxHealth, p.health + dt * 4.5)
  }

  if (keyPressed('KeyF')) {
    const current = p.inVehicle >= 0 ? w.vehicles[p.inVehicle] : null
    if (current && domainOf(VEHICLES[current.def]) === 'air' && current.y > 2.5) {
      // No skydiving out of a hovering helicopter.
    } else if (p.inVehicle >= 0) exitVehicle(w, ev)
    else {
      const id = nearestEnterableVehicle(w)
      if (id >= 0) enterVehicle(w, id, ev)
    }
  }

  if (p.inVehicle >= 0) {
    const v = w.vehicles[p.inVehicle]
    if (!v || !v.alive) {
      p.inVehicle = -1
      engineStop()
    } else {
      const def = VEHICLES[v.def]
      const domain = domainOf(def)

      if (domain === 'air') {
        // Nose pitch translates, stick yaws and banks, collective climbs.
        v.throttle = input.forward
        v.steer = input.right
        const climb = (input.jump ? 1 : 0) - (input.crouch ? 1 : 0)
        const target = 0.5 + climb * 0.5
        v.collective += (target - v.collective) * Math.min(1, dt * 4.5)
        v.braking = 0
        v.handbrake = false
      } else {
        v.throttle = input.forward
        v.braking = input.forward < -0.05 && v.speed > 1 ? 1 : 0
        v.steer = input.right
        v.handbrake = domain === 'road' && input.handbrake
        if (v.handbrake) v.braking = Math.max(v.braking, 0.55)
      }
      if (v.exploded) {
        damagePlayer(w, dt * 55)
        if (Math.random() < dt * 0.9) exitVehicle(w, ev)
      }

      stepVehicleAny(w, v, dt)
      p.x = v.x
      p.z = v.z
      p.y = v.y
      p.vx = v.vx
      p.vz = v.vz

      const rpm = domain === 'air'
        ? 0.55 + v.collective * 0.45
        : clamp(Math.abs(v.speed) / def.topSpeed, 0, 1)
      engineUpdate(0.12 + rpm * 0.88, Math.abs(v.throttle), def.mass > 2500 || domain === 'air')
      w.stats.distance += Math.abs(v.speed) * dt
      w.stats.topSpeed = Math.max(w.stats.topSpeed, Math.abs(v.speed) * 3.6)
      if (v.y > 0.3) {
        w.stats.airTime += dt
        w.stats.bestAir = Math.max(w.stats.bestAir, v.y)
      }

      if (def.emergency === 'police') {
        if (keyPressed('KeyV')) {
          v.sirenOn = !v.sirenOn
          sirenSet(v.sirenOn)
        }
        if (v.sirenOn) {
          v.sirenPhase += dt
          sirenUpdate(v.sirenPhase, 0.9)
        }
      }

      hornTimer -= dt
      if (input.horn && hornTimer <= 0) {
        sfx.horn()
        hornTimer = 0.35
      }

      p.aiming = false
      updateWeapon(w, dt, input.fire, input.reload)
      updateCamera(w, dt)
      collectPickups(w, ev)
      return
    }
  }

  /* ---------------------------------------------------------- on foot */
  p.aiming = input.aim
  const sprinting = input.sprint && !p.aiming && !p.crouching
  const maxSpeed = p.crouching ? 2.4 : p.aiming ? PLAYER.walk : sprinting ? PLAYER.sprint : PLAYER.run

  const fx = forwardX(w.cam.yaw)
  const fz = forwardZ(w.cam.yaw)

  let mx = fx * input.forward + rightX(w.cam.yaw) * input.right
  let mz = fz * input.forward + rightZ(w.cam.yaw) * input.right
  const mag = Math.hypot(mx, mz)
  if (mag > 1) {
    mx /= mag
    mz /= mag
  }
  const moving = mag > 0.05

  const targetVx = mx * maxSpeed
  const targetVz = mz * maxSpeed
  const accel = p.grounded ? PLAYER.accel : PLAYER.accel * 0.28
  p.vx += (targetVx - p.vx) * Math.min(1, accel * dt * 0.24)
  p.vz += (targetVz - p.vz) * Math.min(1, accel * dt * 0.24)

  if (input.jump && p.grounded) {
    p.vy = PLAYER.jump
    p.grounded = false
  }
  p.vy -= GRAVITY * dt
  p.crouching = input.crouch && p.grounded

  p.x += p.vx * dt
  p.z += p.vz * dt
  p.y += p.vy * dt
  if (p.y <= 0) {
    if (p.vy < -14) damagePlayer(w, (-p.vy - 14) * 4)
    p.y = 0
    p.vy = 0
    p.grounded = true
  }

  const res = resolveCircle(w.city, p.x, p.z, PLAYER.radius)
  if (res.hit) {
    p.x = res.x
    p.z = res.z
    const vn = p.vx * res.nx + p.vz * res.nz
    if (vn < 0) {
      p.vx -= vn * res.nx
      p.vz -= vn * res.nz
    }
  }

  // Pushed around by traffic.
  for (const v of w.vehicles) {
    if (!v.alive) continue
    const dx = p.x - v.x
    const dz = p.z - v.z
    const def = VEHICLES[v.def]
    const rr = def.wid * 0.55 + PLAYER.radius
    if (Math.abs(dx) > def.len || Math.abs(dz) > def.len) continue
    const c = Math.cos(-v.heading)
    const s = Math.sin(-v.heading)
    const lx = dx * c - dz * s
    const lz = dx * s + dz * c
    if (Math.abs(lx) < rr && Math.abs(lz) < def.len * 0.5 + PLAYER.radius) {
      const speed = Math.abs(v.speed)
      if (speed > 3.5) {
        damagePlayer(w, speed * 3.2)
        p.vx += v.vx * 0.7
        p.vz += v.vz * 0.7
        p.vy = Math.min(7, speed * 0.35)
        p.grounded = false
      } else {
        const pushX = lx > 0 ? rr - lx : -(rr + lx)
        p.x += (pushX * c + 0 * s) * 0.6
        p.z += (-pushX * s) * 0.6
      }
    }
  }

  p.speed = Math.hypot(p.vx, p.vz)
  p.anim += p.speed * dt * 1.5
  if (moving && p.grounded) {
    footTimer -= dt * Math.max(0.6, p.speed / 4)
    if (footTimer <= 0) {
      footTimer = 0.42
      sfx.footstep(sprinting)
    }
  }

  if (p.aiming || input.fire) {
    p.heading += clamp(angleDiff(w.cam.yaw, p.heading), -12 * dt, 12 * dt)
  } else if (moving) {
    const want = Math.atan2(mx, mz)
    p.heading += clamp(angleDiff(want, p.heading), -14 * dt, 14 * dt)
  }

  updateWeapon(w, dt, input.fire, input.reload)
  updateCamera(w, dt)
  collectPickups(w, ev)

  // Arrest check — cops close in when you are on foot and wanted.
  if (w.wanted > 0) {
    let copClose = false
    for (const ped of w.peds) {
      if (!ped.alive || !ped.isCop || ped.state === 'dead') continue
      if (Math.hypot(ped.x - p.x, ped.z - p.z) < 2.4) {
        copClose = true
        break
      }
    }
    if (copClose && p.health < 45) {
      bustTimer += dt
      if (bustTimer > 1.6) {
        bustTimer = 0
        ev?.onBusted?.()
      }
    } else bustTimer = Math.max(0, bustTimer - dt)
  } else bustTimer = 0

}
