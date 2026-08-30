import { CELL, GN, HALF, ROAD } from '../config'
import { Surface, boxesNear, nearestNode, surfaceAt, type CityData } from '../world/city'
import type { Ped, Vehicle, World } from '../world/runtime'

export interface Hit {
  hit: boolean
  t: number
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  kind: 'none' | 'world' | 'ped' | 'vehicle' | 'ground'
  index: number
}

const NO_HIT: Hit = { hit: false, t: Infinity, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, kind: 'none', index: -1 }

let stamp: Uint32Array | null = null
let stampGen = 1

function marks(city: CityData) {
  if (!stamp || stamp.length !== city.boxes.length) stamp = new Uint32Array(city.boxes.length)
  return stamp
}

export interface Push {
  x: number
  z: number
  hit: boolean
  nx: number
  nz: number
  depth: number
}

const push: Push = { x: 0, z: 0, hit: false, nx: 0, nz: 0, depth: 0 }

/** Slide a circle out of every building footprint it overlaps. */
export function resolveCircle(city: CityData, x: number, z: number, r: number, maxHeight = 0): Push {
  push.x = x
  push.z = z
  push.hit = false
  push.nx = 0
  push.nz = 0
  push.depth = 0

  for (let pass = 0; pass < 3; pass++) {
    let moved = false
    for (let oj = -1; oj <= 1; oj++) {
      for (let oi = -1; oi <= 1; oi++) {
        const list = boxesNear(city, push.x + oi * r * 2.2, push.z + oj * r * 2.2)
        for (let k = 0; k < list.length; k++) {
          const b = city.boxes[list[k]]
          if (b.h <= maxHeight) continue
          const dx = push.x - b.x
          const dz = push.z - b.z
          const px = b.hw + r - Math.abs(dx)
          if (px <= 0) continue
          const pz = b.hd + r - Math.abs(dz)
          if (pz <= 0) continue
          moved = true
          push.hit = true
          if (px < pz) {
            const s = dx < 0 ? -1 : 1
            push.x = b.x + s * (b.hw + r)
            push.nx = s
            push.nz = 0
            push.depth = Math.max(push.depth, px)
          } else {
            const s = dz < 0 ? -1 : 1
            push.z = b.z + s * (b.hd + r)
            push.nx = 0
            push.nz = s
            push.depth = Math.max(push.depth, pz)
          }
        }
      }
    }
    if (!moved) break
  }
  return push
}

/** True when a circle would overlap any building. */
export function circleBlocked(city: CityData, x: number, z: number, r: number): boolean {
  const list = boxesNear(city, x, z)
  for (let k = 0; k < list.length; k++) {
    const b = city.boxes[list[k]]
    if (Math.abs(x - b.x) < b.hw + r && Math.abs(z - b.z) < b.hd + r) return true
  }
  return false
}

function rayAabb(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  minx: number, miny: number, minz: number, maxx: number, maxy: number, maxz: number,
): number {
  const ix = 1 / (dx || 1e-9)
  const iy = 1 / (dy || 1e-9)
  const iz = 1 / (dz || 1e-9)
  let t0 = (minx - ox) * ix
  let t1 = (maxx - ox) * ix
  if (t0 > t1) { const t = t0; t0 = t1; t1 = t }
  let u0 = (miny - oy) * iy
  let u1 = (maxy - oy) * iy
  if (u0 > u1) { const t = u0; u0 = u1; u1 = t }
  t0 = Math.max(t0, u0)
  t1 = Math.min(t1, u1)
  if (t1 < t0) return -1
  let v0 = (minz - oz) * iz
  let v1 = (maxz - oz) * iz
  if (v0 > v1) { const t = v0; v0 = v1; v1 = t }
  t0 = Math.max(t0, v0)
  t1 = Math.min(t1, v1)
  if (t1 < t0 || t1 < 0) return -1
  return t0 >= 0 ? t0 : t1
}

/** Ray against the static city. Marches the grid so long shots stay cheap. */
export function rayCity(
  city: CityData, ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number, maxT: number,
): Hit {
  const m = marks(city)
  const gen = ++stampGen
  let best = maxT
  let bestIdx = -1
  let bestNx = 0
  let bestNy = 0
  let bestNz = 0

  let i = Math.floor((ox + HALF) / CELL)
  let j = Math.floor((oz + HALF) / CELL)
  const stepI = dx > 0 ? 1 : -1
  const stepJ = dz > 0 ? 1 : -1
  const tDeltaX = Math.abs(CELL / (dx || 1e-9))
  const tDeltaZ = Math.abs(CELL / (dz || 1e-9))
  const nextBoundX = (i + (dx > 0 ? 1 : 0)) * CELL - HALF
  const nextBoundZ = (j + (dz > 0 ? 1 : 0)) * CELL - HALF
  let tMaxX = Math.abs((nextBoundX - ox) / (dx || 1e-9))
  let tMaxZ = Math.abs((nextBoundZ - oz) / (dz || 1e-9))

  for (let guard = 0; guard < 256; guard++) {
    if (i >= 0 && j >= 0 && i < GN && j < GN) {
      const list = boxesNear(city, i * CELL - HALF + 1, j * CELL - HALF + 1)
      for (let k = 0; k < list.length; k++) {
        const idx = list[k]
        if (m[idx] === gen) continue
        m[idx] = gen
        const b = city.boxes[idx]
        const t = rayAabb(ox, oy, oz, dx, dy, dz, b.x - b.hw, 0, b.z - b.hd, b.x + b.hw, b.h, b.z + b.hd)
        if (t >= 0 && t < best) {
          best = t
          bestIdx = idx
          const hx = ox + dx * t
          const hy = oy + dy * t
          const hz = oz + dz * t
          const ex = Math.abs(Math.abs(hx - b.x) - b.hw)
          const ey = Math.abs(hy - b.h)
          const ez = Math.abs(Math.abs(hz - b.z) - b.hd)
          if (ey < ex && ey < ez) { bestNx = 0; bestNy = 1; bestNz = 0 }
          else if (ex < ez) { bestNx = Math.sign(hx - b.x); bestNy = 0; bestNz = 0 }
          else { bestNx = 0; bestNy = 0; bestNz = Math.sign(hz - b.z) }
        }
      }
    }
    if (Math.min(tMaxX, tMaxZ) > best) break
    if (tMaxX < tMaxZ) {
      tMaxX += tDeltaX
      i += stepI
    } else {
      tMaxZ += tDeltaZ
      j += stepJ
    }
    if (Math.min(tMaxX, tMaxZ) > maxT) break
  }

  if (bestIdx < 0) return NO_HIT
  return {
    hit: true, t: best, x: ox + dx * best, y: oy + dy * best, z: oz + dz * best,
    nx: bestNx, ny: bestNy, nz: bestNz, kind: 'world', index: bestIdx,
  }
}

function rayCylinder(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  cx: number, cy: number, cz: number, r: number, h: number, maxT: number,
): number {
  const mx = ox - cx
  const mz = oz - cz
  const a = dx * dx + dz * dz
  if (a < 1e-8) return -1
  const b = 2 * (mx * dx + mz * dz)
  const c = mx * mx + mz * mz - r * r
  const disc = b * b - 4 * a * c
  if (disc < 0) return -1
  const sq = Math.sqrt(disc)
  let t = (-b - sq) / (2 * a)
  if (t < 0) t = (-b + sq) / (2 * a)
  if (t < 0 || t > maxT) return -1
  const y = oy + dy * t
  if (y < cy || y > cy + h) return -1
  return t
}

/** Ray against an oriented vehicle box. */
export function rayVehicle(
  v: Vehicle, halfLen: number, halfWid: number, height: number,
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number,
): number {
  const c = Math.cos(-v.heading)
  const s = Math.sin(-v.heading)
  const rx = ox - v.x
  const rz = oz - v.z
  const lx = rx * c - rz * s
  const lz = rx * s + rz * c
  const ldx = dx * c - dz * s
  const ldz = dx * s + dz * c
  const t = rayAabb(lx, oy - v.y, lz, ldx, dy, ldz, -halfWid, 0, -halfLen, halfWid, height, halfLen)
  return t >= 0 && t <= maxT ? t : -1
}

export interface WorldHit extends Hit {
  ped: Ped | null
  vehicle: Vehicle | null
}

/** Full scene raycast used by every hitscan weapon and by the AI line-of-sight. */
export function raycastAll(
  w: World, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  maxT: number, skipVehicle = -1, skipPed = -1,
): WorldHit {
  const cityHit = rayCity(w.city, ox, oy, oz, dx, dy, dz, maxT)
  let best = cityHit.hit ? cityHit.t : maxT
  let result: WorldHit = { ...(cityHit.hit ? cityHit : NO_HIT), ped: null, vehicle: null }

  // Ground plane.
  if (dy < -1e-6) {
    const tg = -oy / dy
    if (tg > 0 && tg < best) {
      best = tg
      result = {
        hit: true, t: tg, x: ox + dx * tg, y: 0, z: oz + dz * tg,
        nx: 0, ny: 1, nz: 0, kind: 'ground', index: -1, ped: null, vehicle: null,
      }
    }
  }

  for (const p of w.peds) {
    if (!p.alive || p.state === 'dead' || p.id === skipPed) continue
    if (Math.abs(p.x - ox) > best + 2 || Math.abs(p.z - oz) > best + 2) continue
    const t = rayCylinder(ox, oy, oz, dx, dy, dz, p.x, p.y, p.z, 0.42 * p.scale, 1.85 * p.scale, best)
    if (t > 0 && t < best) {
      best = t
      result = {
        hit: true, t, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t,
        nx: -dx, ny: -dy, nz: -dz, kind: 'ped', index: p.id, ped: p, vehicle: null,
      }
    }
  }

  for (const v of w.vehicles) {
    if (!v.alive || v.id === skipVehicle) continue
    if (Math.abs(v.x - ox) > best + 6 || Math.abs(v.z - oz) > best + 6) continue
    const t = rayVehicle(v, 2.6, 1.1, 1.7, ox, oy, oz, dx, dy, dz, best)
    if (t > 0 && t < best) {
      best = t
      result = {
        hit: true, t, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t,
        nx: -dx, ny: -dy, nz: -dz, kind: 'vehicle', index: v.id, ped: null, vehicle: v,
      }
    }
  }

  return result
}

/** Cheap occlusion test between two points (buildings only). */
export function hasLineOfSight(w: World, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const dx = bx - ax
  const dy = by - ay
  const dz = bz - az
  const len = Math.hypot(dx, dy, dz)
  if (len < 0.001) return true
  const h = rayCity(w.city, ax, ay, az, dx / len, dy / len, dz / len, len - 0.4)
  return !h.hit
}


/**
 * A safe place to put a person: on the pavement beside the nearest junction,
 * clear of buildings and out of the carriageway. Dropping the player onto a
 * road node span put them in the middle of moving traffic.
 */
export function sidewalkNear(city: CityData, x: number, z: number): { x: number; z: number } {
  const idx = nearestNode(city, x, z)
  const node = city.nodes[idx]
  if (!node) return { x, z }

  const off = ROAD / 2 + 1.9
  const corners: [number, number][] = [
    [off, off], [off, -off], [-off, off], [-off, -off],
  ]
  for (const [ox, oz] of corners) {
    const px = node.x + ox
    const pz = node.z + oz
    if (surfaceAt(city, px, pz) !== Surface.Block) continue
    if (circleBlocked(city, px, pz, 0.9)) continue
    return { x: px, z: pz }
  }
  return { x: node.x, z: node.z }
}
