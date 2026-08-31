/**
 * Staging for the shader warm-up.
 *
 * Three compiles a program the first time an object is actually drawn, and the
 * shadow pass compiles its own depth variants on top. Anything that only appears
 * once something happens — a vehicle archetype, a particle kind, an explosion —
 * would otherwise compile mid-play, which is a visible stall.
 *
 * So we stage one of everything in front of the camera, let it render for a few
 * real frames, then clear it. Kept in the game layer, away from React, so its
 * coverage can be asserted in tests.
 */
import { VEHICLES, WEAPONS } from './defs'
import { spawnParticle, spawnSkid, spawnTracer, type World } from './world/runtime'
import { resetVehicle } from './systems/traffic'
import { spawnPed } from './systems/peds'

export const WARMUP_FRAMES = 6
export const WARMUP_TAG = '__warmup'
/** Every `Particle.kind` the renderer knows how to draw. */
export const PARTICLE_KINDS = [0, 1, 2, 3, 4, 5, 6]

export function stageWarmupScene(w: World) {
  const p = w.player

  // One of every vehicle archetype, inside the shadow camera so the depth
  // variants compile as well as the colour ones.
  VEHICLES.forEach((def, idx) => {
    const slot = w.vehicles.find((v) => !v.alive)
    if (!slot) return
    resetVehicle(slot, idx)
    slot.role = 'parked'
    slot.missionTag = WARMUP_TAG
    slot.x = p.x + ((idx % 6) - 3) * 4
    slot.z = p.z + 12 + Math.floor(idx / 6) * 5
    slot.y = def.domain === 'air' ? 3 : 0
    slot.health = def.health * 0.5 // exercises the damage deformation path
    slot.sirenOn = true
    slot.lightsOn = true
  })

  for (let i = 0; i < 6; i++) {
    const ped = spawnPed(w, p.x + (i - 3) * 2, p.z + 6, { faction: i % 3 })
    if (ped) ped.mission = true
  }

  for (const kind of PARTICLE_KINDS) {
    for (let i = 0; i < 3; i++) {
      spawnParticle(
        w, p.x + (Math.random() - 0.5) * 6, 1.5 + Math.random() * 2, p.z + 8,
        0, 0.2, 0, 4, 0.5, kind, 1, 0.8, 0.6, 0.5, 0,
      )
    }
  }

  spawnTracer(w, p.x, 1.5, p.z, p.x + 8, 1.5, p.z + 8)
  for (let i = 0; i < 4; i++) spawnSkid(w, p.x + i * 0.4, p.z + 4, 0, 0.25, 1)
  const boom = w.explosions.find((e) => e.t < 0)
  if (boom) {
    boom.x = p.x + 10
    boom.y = 1.4
    boom.z = p.z + 14
    boom.t = 0.4
    boom.power = 1
  }
  w.pickups.push({
    alive: true, x: p.x + 3, y: 1.2, z: p.z + 5,
    kind: 'weapon', value: 2, tag: WARMUP_TAG, spin: 0,
  })
  w.markers.push({ x: p.x + 6, z: p.z + 10, r: 5, kind: 'objective', label: 'warmup', id: WARMUP_TAG })
  void WEAPONS
}

export function clearWarmupScene(w: World) {
  for (const v of w.vehicles) if (v.missionTag === WARMUP_TAG) v.alive = false
  for (const ped of w.peds) ped.alive = false
  for (const part of w.particles) part.alive = false
  for (const t of w.tracers) t.alive = false
  for (const s of w.skids) s.alive = false
  for (const e of w.explosions) e.t = -1
  w.pickups = w.pickups.filter((x) => x.tag !== WARMUP_TAG)
  w.markers = w.markers.filter((m) => m.id !== WARMUP_TAG)
}
