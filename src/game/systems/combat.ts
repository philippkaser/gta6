import { WEAPONS } from '../defs'
import { GRAVITY } from '../config'
import { spawnParticle, spawnTracer, type World } from '../world/runtime'
import { raycastAll, rayCity } from './collision'
import { rightX, rightZ } from '../heading'
import { damagePed, damagePlayer, panic } from './peds'
import { damageVehicle } from './vehicles'
import { sfx } from '../audio'

let recoilDebt = 0

/** Settle the muzzle back down after a burst instead of drifting skyward. */
export function settleRecoil(w: World, dt: number) {
  if (recoilDebt <= 0.0001) return
  const give = Math.min(recoilDebt, dt * 0.9)
  recoilDebt -= give
  w.cam.pitch -= give
}

export function camForward(w: World): [number, number, number] {
  const cp = Math.cos(w.cam.pitch)
  return [Math.sin(w.cam.yaw) * cp, Math.sin(w.cam.pitch), Math.cos(w.cam.yaw) * cp]
}

/** Muzzle position: roughly the player's shoulder, offset along the aim. */
function muzzle(w: World): [number, number, number] {
  const p = w.player
  const [fx, fy, fz] = camForward(w)
  const inCar = p.inVehicle >= 0
  const h = inCar ? 1.0 : p.crouching ? 1.05 : 1.42
  // Muzzle sits at the right shoulder, matching the aim camera.
  return [
    p.x + rightX(w.cam.yaw) * 0.34 + fx * 0.5,
    p.y + h + fy * 0.35,
    p.z + rightZ(w.cam.yaw) * 0.34 + fz * 0.5,
  ]
}

export function explode(
  w: World, x: number, y: number, z: number, damage: number, radius: number, fromPlayer: boolean,
) {
  for (const e of w.explosions) {
    if (e.t >= 0) continue
    e.x = x
    e.y = y
    e.z = z
    e.t = 0
    e.power = radius / 11
    break
  }
  sfx.explosion(Math.hypot(x - w.player.x, z - w.player.z))

  for (let k = 0; k < 40; k++) {
    const a = Math.random() * Math.PI * 2
    const s = 3 + Math.random() * 15
    spawnParticle(w, x, y, z, Math.cos(a) * s, 2 + Math.random() * 12, Math.sin(a) * s,
      0.6 + Math.random() * 0.7, 0.5 + Math.random() * 0.8, 2, 1, 0.62 + Math.random() * 0.28, 0.14, 1.6, 4)
  }
  for (let k = 0; k < 22; k++) {
    const a = Math.random() * Math.PI * 2
    spawnParticle(w, x, y + 0.4, z, Math.cos(a) * 3.5, 2 + Math.random() * 4, Math.sin(a) * 3.5,
      2.4 + Math.random() * 1.6, 1.8 + Math.random() * 2.2, 1, 0.2, 0.2, 0.22, 0.65, -0.7)
  }

  for (const ped of w.peds) {
    if (!ped.alive || ped.state === 'dead') continue
    const d = Math.hypot(ped.x - x, ped.z - z)
    if (d > radius) continue
    const f = 1 - d / radius
    damagePed(w, ped, damage * f, fromPlayer, (ped.x - x) / (d || 1), (ped.z - z) / (d || 1))
  }
  for (const v of w.vehicles) {
    if (!v.alive) continue
    const d = Math.hypot(v.x - x, v.z - z)
    if (d > radius * 1.4) continue
    const f = 1 - d / (radius * 1.4)
    damageVehicle(w, v, damage * f * 1.6)
    v.vx += ((v.x - x) / (d || 1)) * 16 * f
    v.vz += ((v.z - z) / (d || 1)) * 16 * f
    v.vy += 6 * f
  }
  const dp = Math.hypot(w.player.x - x, w.player.z - z)
  if (dp < radius) {
    damagePlayer(w, damage * (1 - dp / radius) * 0.75)
    w.cam.shake = Math.min(2, w.cam.shake + 1.2 * (1 - dp / radius))
  } else if (dp < radius * 3) {
    w.cam.shake = Math.min(2, w.cam.shake + 0.4 * (1 - dp / (radius * 3)))
  }
  if (fromPlayer) w.wantedHeat += 180
  panic(w, x, z, radius * 4)
}

function impactFx(w: World, hitKind: string, x: number, y: number, z: number, nx: number, ny: number, nz: number) {
  if (hitKind === 'ped') {
    for (let k = 0; k < 7; k++) {
      spawnParticle(w, x, y, z, nx * 2 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, nz * 2 + (Math.random() - 0.5) * 3,
        0.55, 0.085, 3, 0.6, 0.04, 0.06, 3, 10)
    }
    return
  }
  const glass = hitKind === 'vehicle'
  for (let k = 0; k < (glass ? 9 : 7); k++) {
    spawnParticle(w, x, y, z,
      nx * (2 + Math.random() * 4) + (Math.random() - 0.5) * 3,
      ny * 2 + Math.random() * 3,
      nz * (2 + Math.random() * 4) + (Math.random() - 0.5) * 3,
      0.32 + Math.random() * 0.25, 0.075, glass ? 5 : 0,
      glass ? 0.7 : 1, glass ? 0.85 : 0.8, glass ? 1 : 0.4, 3.4, 13)
  }
  spawnParticle(w, x + nx * 0.1, y + ny * 0.1, z + nz * 0.1, 0, 0.35, 0, 0.7, 0.5, 1, 0.6, 0.6, 0.62, 1.6, -0.2)
}

function fireHitscan(w: World, dmg: number, spread: number, range: number, pellets: number) {
  const p = w.player
  const [cfx, cfy, cfz] = camForward(w)
  const [mx, my, mz] = muzzle(w)
  const cam = w.cam

  for (let i = 0; i < pellets; i++) {
    let dx = cfx + (Math.random() - 0.5) * spread * 2
    let dy = cfy + (Math.random() - 0.5) * spread * 2
    let dz = cfz + (Math.random() - 0.5) * spread * 2
    const n = Math.hypot(dx, dy, dz)
    dx /= n
    dy /= n
    dz /= n

    const hit = raycastAll(w, cam.x, cam.y, cam.z, dx, dy, dz, range + cam.dist, p.inVehicle)
    const ex = hit.hit ? hit.x : cam.x + dx * range
    const ey = hit.hit ? hit.y : cam.y + dy * range
    const ez = hit.hit ? hit.z : cam.z + dz * range
    spawnTracer(w, mx, my, mz, ex, ey, ez)

    if (!hit.hit) continue
    impactFx(w, hit.kind, hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz)
    w.stats.hits++
    if (hit.ped) {
      const headshot = hit.y > hit.ped.y + 1.55 * hit.ped.scale
      damagePed(w, hit.ped, headshot ? dmg * 2.6 : dmg, true, dx, dz)
    } else if (hit.vehicle) {
      damageVehicle(w, hit.vehicle, dmg * 0.65)
      if (hit.vehicle.occupant === 'ai' && Math.random() < 0.25) {
        hit.vehicle.fleeing = true
        hit.vehicle.aiSpeedLimit = 22
      }
    }
  }

  w.stats.shotsFired += pellets
  w.wantedHeat += 14
  panic(w, p.x, p.z, 48)
}

function spawnProjectile(w: World, kind: 'rocket' | 'grenade', dmg: number, splash: number) {
  const [cfx, cfy, cfz] = camForward(w)
  const [mx, my, mz] = muzzle(w)
  for (const pr of w.projectiles) {
    if (pr.alive) continue
    pr.alive = true
    pr.x = mx
    pr.y = my
    pr.z = mz
    const speed = kind === 'rocket' ? 62 : 24
    pr.vx = cfx * speed
    pr.vy = cfy * speed + (kind === 'grenade' ? 6 : 0)
    pr.vz = cfz * speed
    pr.life = kind === 'rocket' ? 6 : 2.6
    pr.kind = kind
    pr.damage = dmg
    pr.splash = splash
    pr.friendly = true
    return
  }
}

export function updateProjectiles(w: World, dt: number) {
  for (const pr of w.projectiles) {
    if (!pr.alive) continue
    pr.life -= dt
    if (pr.kind === 'grenade') {
      pr.vy -= GRAVITY * dt
      pr.vx *= 1 - dt * 0.5
      pr.vz *= 1 - dt * 0.5
    }
    const dx = pr.vx * dt
    const dy = pr.vy * dt
    const dz = pr.vz * dt
    const len = Math.hypot(dx, dy, dz) || 1e-6
    const hit = raycastAll(w, pr.x, pr.y, pr.z, dx / len, dy / len, dz / len, len, w.player.inVehicle)

    if (pr.kind === 'rocket') {
      spawnParticle(w, pr.x, pr.y, pr.z, (Math.random() - 0.5) * 0.8, 0.5, (Math.random() - 0.5) * 0.8,
        0.75, 0.45, 1, 0.75, 0.75, 0.78, 1.1, -0.35)
      spawnParticle(w, pr.x, pr.y, pr.z, 0, 0, 0, 0.14, 0.36, 2, 1, 0.7, 0.25, 2, 0)
    }

    if (hit.hit) {
      explode(w, hit.x, hit.y, hit.z, pr.damage, pr.splash, pr.friendly)
      pr.alive = false
      continue
    }

    pr.x += dx
    pr.y += dy
    pr.z += dz

    if (pr.y <= 0) {
      if (pr.kind === 'grenade' && pr.life > 0.35) {
        pr.y = 0.02
        pr.vy = -pr.vy * 0.42
        pr.vx *= 0.7
        pr.vz *= 0.7
      } else {
        explode(w, pr.x, Math.max(0.2, pr.y), pr.z, pr.damage, pr.splash, pr.friendly)
        pr.alive = false
        continue
      }
    }
    if (pr.life <= 0) {
      explode(w, pr.x, pr.y, pr.z, pr.damage, pr.splash, pr.friendly)
      pr.alive = false
    }
  }
}

function meleeSwing(w: World, dmg: number, range: number) {
  const p = w.player
  const [cfx, , cfz] = camForward(w)
  let best: (typeof w.peds)[number] | null = null
  let bestD = range
  for (const ped of w.peds) {
    if (!ped.alive || ped.state === 'dead') continue
    const dx = ped.x - p.x
    const dz = ped.z - p.z
    const d = Math.hypot(dx, dz)
    if (d > bestD) continue
    if ((dx / d) * cfx + (dz / d) * cfz < 0.35) continue
    best = ped
    bestD = d
  }
  if (best) {
    damagePed(w, best, dmg, true, cfx, cfz)
    best.vx += cfx * 5
    best.vz += cfz * 5
    sfx.punch(true)
  } else {
    sfx.punch(false)
  }
  for (const v of w.vehicles) {
    if (!v.alive) continue
    if (Math.hypot(v.x - p.x, v.z - p.z) < range + 2) damageVehicle(w, v, dmg * 0.5)
  }
}

let triggerHeld = false

/** Weapon trigger logic driven from the player update. */
export function updateWeapon(w: World, dt: number, wantFire: boolean, wantReload: boolean) {
  const p = w.player
  const def = WEAPONS[p.weapon]
  p.fireCd -= dt
  p.recoil *= 1 - Math.min(1, dt * 6)

  // Semi-automatic weapons need the trigger released between shots.
  const freshPull = wantFire && !triggerHeld
  triggerHeld = wantFire
  const triggerOk = def.auto ? wantFire : freshPull

  if (p.reloadT > 0) {
    p.reloadT -= dt
    if (p.reloadT <= 0) {
      const need = def.clip - p.clip[p.weapon]
      const take = Math.min(need, p.ammo[p.weapon])
      p.clip[p.weapon] += take
      if (Number.isFinite(p.ammo[p.weapon])) p.ammo[p.weapon] -= take
    }
    return
  }

  const clipEmpty = !def.melee && p.clip[p.weapon] <= 0
  if ((wantReload || clipEmpty) && !def.melee && p.clip[p.weapon] < def.clip && p.ammo[p.weapon] > 0) {
    p.reloadT = def.reload
    sfx.reload()
    return
  }

  if (!triggerOk || p.fireCd > 0 || p.dead > 0) return
  if (clipEmpty) {
    if (p.ammo[p.weapon] <= 0) sfx.dryFire()
    p.fireCd = 0.35
    return
  }

  p.fireCd = 60 / def.rpm
  if (!def.melee) p.clip[p.weapon]--
  p.recoil = Math.min(2.4, p.recoil + def.recoil * 0.35)
  w.cam.shake = Math.min(1.6, w.cam.shake + def.recoil * 0.035)
  const kick = def.recoil * 0.0075
  w.cam.pitch = Math.min(1.2, w.cam.pitch + kick)
  recoilDebt += kick

  if (def.melee) {
    meleeSwing(w, def.damage, def.range)
    return
  }

  sfx.gunshot(p.weapon)
  const [mx, my, mz] = muzzle(w)
  const [cfx, cfy, cfz] = camForward(w)
  spawnParticle(w, mx + cfx * 0.3, my + cfy * 0.3, mz + cfz * 0.3, cfx * 3, cfy * 3 + 0.4, cfz * 3,
    0.055, 0.5 + def.recoil * 0.1, 2, 1, 0.86, 0.5, 5, 0)
  spawnParticle(w, mx, my, mz, cfx * 1.2, 0.7, cfz * 1.2, 0.6, 0.24, 1, 0.7, 0.7, 0.72, 2, -0.15)

  if (def.projectile) spawnProjectile(w, def.projectile, def.damage, def.splash ?? 8)
  else fireHitscan(w, def.damage, def.spread * (p.aiming ? 0.45 : 1), def.range, def.pellets)
}

export function updateParticles(w: World, dt: number) {
  for (const p of w.particles) {
    if (!p.alive) continue
    p.life -= dt
    if (p.life <= 0) {
      p.alive = false
      continue
    }
    p.vy -= p.gravity * dt
    const damp = 1 - Math.min(1, p.drag * dt)
    p.vx *= damp
    p.vz *= damp
    if (p.kind !== 1 && p.kind !== 2) p.vy *= damp
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.z += p.vz * dt
    if (p.y < 0.03 && p.gravity > 0) {
      p.y = 0.03
      p.vy *= -0.32
      p.vx *= 0.6
      p.vz *= 0.6
    }
  }
  for (const t of w.tracers) {
    if (!t.alive) continue
    t.life -= dt
    if (t.life <= 0) t.alive = false
  }
  for (const s of w.skids) {
    if (!s.alive) continue
    s.life -= dt
    if (s.life <= 0) s.alive = false
  }
  for (const e of w.explosions) {
    if (e.t < 0) continue
    e.t += dt
    if (e.t > 1.1) e.t = -1
  }
}

/** Line-of-fire helper used by the mission scripting. */
export function clearShot(w: World, x: number, z: number) {
  const p = w.player
  const dx = x - p.x
  const dz = z - p.z
  const len = Math.hypot(dx, dz) || 1
  return !rayCity(w.city, p.x, 1.4, p.z, dx / len, 0, dz / len, len).hit
}
