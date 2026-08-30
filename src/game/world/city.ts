import { BLOCK, CELL, D, GN, HALF, ROAD, cellToWorld, nodePos } from '../config'
import { fbm2, mulberry, noise1 } from '../rng'

export interface Building {
  x: number
  z: number
  w: number
  d: number
  h: number
  y: number
  rot: number
  district: number
  tint: number
  kind: number // 0 tower, 1 mid-rise, 2 house, 3 warehouse, 4 hangar
}

export interface Prop {
  x: number
  z: number
  rot: number
  scale: number
  kind: number
}

export interface RoadNode {
  i: number
  j: number
  x: number
  z: number
  links: number[] // indices into nodes
  light: number // 0 = north/south green, 1 = east/west green
}

export interface Box {
  x: number
  z: number
  hw: number
  hd: number
  h: number
}

export interface CityData {
  districts: Uint8Array // GN*GN
  buildings: Building[]
  palms: Prop[]
  trees: Prop[]
  lamps: Prop[]
  neons: Prop[]
  boxes: Box[]
  nodes: RoadNode[]
  nodeIndex: Int32Array // GN*GN -> node index or -1
  spawns: { x: number; z: number }[]
  /** Open ground large enough to land and take off from. */
  helipads: { x: number; z: number }[]
  /** Water within stepping distance of a quay, for moored boats. */
  moorings: { x: number; z: number; heading: number }[]
  landmarks: { x: number; z: number; name: string; kind: number }[]
}

const SEED = 20260614

/* -------------------------------------------------------------- districts */

function districtFor(i: number, j: number): number {
  const u = (i + 0.5) / GN * 2 - 1
  const v = (j + 0.5) / GN * 2 - 1
  const r = Math.hypot(u, v)
  const ang = Math.atan2(v, u)

  // Wobbly coastline so the island never reads as a disc.
  const coast =
    0.9 + 0.17 * noise1(ang * 1.7 + 3.1) + 0.1 * noise1(ang * 3.3 + 11.7) + 0.05 * noise1(ang * 7.9 + 2.2)
  if (r > coast) return D.WATER

  // A bay bitten out of the south-east shoreline.
  const bay = Math.hypot(u - 0.92, v - 0.74)
  if (bay < 0.46 + 0.09 * noise1(ang * 5 + 7)) return D.WATER

  // Canal cutting the island in half, with three causeways over it.
  const canal = v - (-0.12 + 0.34 * Math.sin(u * 2.1 + 0.6))
  const onCanal = Math.abs(canal) < 0.052
  const bridgeCols = [6, 15, 25]
  if (onCanal) return bridgeCols.includes(i) ? D.BRIDGE : D.WATER

  // Airport occupies a rectangle in the north-west flats.
  if (i >= 2 && i <= 9 && j >= 2 && j <= 6) return D.AIRPORT

  const beachBand = coast - r
  if (beachBand < 0.1) return D.BEACH

  // Warp the radial zoning so the districts interlock instead of ringing.
  const warp = 0.19 * (fbm2(i * 0.14 + 5.2, j * 0.14 - 3.7, 3) - 0.5) * 2
  const rr = r + warp

  if (fbm2(i * 0.22 - 11, j * 0.22 + 4, 2) > 0.79) return D.PARK

  // Industrial wedge along the working waterfront.
  const towardPort = Math.cos(ang - 2.45)
  if (towardPort > 0.62 && rr > 0.42) return D.INDUSTRIAL

  if (rr < 0.26) return D.DOWNTOWN
  if (rr < 0.45) return D.COMMERCIAL
  if (rr < 0.66) return D.RESIDENTIAL
  return D.SUBURB
}

/* -------------------------------------------------------------- buildings */

interface Lot {
  x: number
  z: number
  w: number
  d: number
}

/**
 * Recursively split a block footprint into buildable lots.
 *
 * Every split keeps both halves at or above `minSize`, so no lot can come out
 * narrower than a building needs. Emitting slivers here used to force the
 * caller to clamp footprints up to a floor, which pushed buildings straight
 * through their neighbours.
 */
function subdivide(x: number, z: number, w: number, d: number, minSize: number, rand: () => number, out: Lot[]) {
  const canSplitW = w >= minSize * 2
  const canSplitD = d >= minSize * 2
  if ((!canSplitW && !canSplitD) || out.length > 400) {
    out.push({ x, z, w, d })
    return
  }

  let splitAlongW: boolean
  if (canSplitW && canSplitD) splitAlongW = w > d ? rand() < 0.86 : rand() < 0.14
  else splitAlongW = canSplitW

  const span = splitAlongW ? w : d
  const floor = minSize / span // <= 0.5, because span >= minSize * 2
  const t = floor + rand() * (1 - floor * 2)

  if (splitAlongW) {
    const a = w * t
    subdivide(x - (w - a) / 2, z, a, d, minSize, rand, out)
    subdivide(x + a / 2, z, w - a, d, minSize, rand, out)
  } else {
    const a = d * t
    subdivide(x, z - (d - a) / 2, w, a, minSize, rand, out)
    subdivide(x, z + a / 2, w, d - a, minSize, rand, out)
  }
}

function buildBlock(i: number, j: number, district: number, city: CityData, rand: () => number) {
  const ox = cellToWorld(i) + ROAD + BLOCK / 2
  const oz = cellToWorld(j) + ROAD + BLOCK / 2
  const inner = BLOCK - 6 // leave the sidewalk clear

  if (district === D.PARK) {
    for (let k = 0; k < 14; k++) {
      city.trees.push({
        x: ox + (rand() - 0.5) * inner,
        z: oz + (rand() - 0.5) * inner,
        rot: rand() * Math.PI * 2,
        scale: 0.8 + rand() * 0.8,
        kind: rand() < 0.3 ? 1 : 0,
      })
    }
    return
  }

  if (district === D.BEACH) {
    // Boardwalk strip: a few pastel low-rises plus palms.
    if (rand() < 0.55) {
      const w = 14 + rand() * 16
      const d = 12 + rand() * 14
      const h = 7 + rand() * 12
      city.buildings.push({
        x: ox + (rand() - 0.5) * (inner - w),
        z: oz + (rand() - 0.5) * (inner - d),
        w,
        d,
        h,
        y: 0,
        rot: 0,
        district,
        tint: rand(),
        kind: 2,
      })
    }
    for (let k = 0; k < 5; k++) {
      city.palms.push({
        x: ox + (rand() - 0.5) * inner,
        z: oz + (rand() - 0.5) * inner,
        rot: rand() * Math.PI * 2,
        scale: 0.85 + rand() * 0.7,
        kind: 0,
      })
    }
    return
  }

  if (district === D.AIRPORT) {
    if (rand() < 0.22) {
      const w = 30 + rand() * 20
      const d = 24 + rand() * 16
      city.buildings.push({
        x: ox,
        z: oz,
        w,
        d,
        h: 13 + rand() * 8,
        y: 0,
        rot: 0,
        district,
        tint: rand(),
        kind: 4,
      })
    }
    return
  }

  const lots: Lot[] = []
  const minLot =
    district === D.DOWNTOWN ? 24 : district === D.COMMERCIAL ? 17 : district === D.INDUSTRIAL ? 26 : 12
  subdivide(ox, oz, inner, inner, minLot, rand, lots)

  for (const lot of lots) {
    if (rand() < (district === D.SUBURB ? 0.24 : 0.1)) continue // vacant lot / yard
    const inset = district === D.SUBURB ? 3.2 : 1.1
    const w = lot.w - inset * 2
    const d = lot.d - inset * 2
    if (w < 4.5 || d < 4.5) continue // lot too small to build on; leave it as yard
    const foot = Math.min(w, d)

    let h: number
    let kind: number
    switch (district) {
      case D.DOWNTOWN:
        h = 42 + Math.pow(rand(), 1.7) * 165 * Math.min(1, foot / 26)
        kind = 0
        break
      case D.COMMERCIAL:
        h = 16 + Math.pow(rand(), 1.5) * 52
        kind = rand() < 0.25 ? 0 : 1
        break
      case D.RESIDENTIAL:
        h = 9 + Math.pow(rand(), 1.4) * 30
        kind = 1
        break
      case D.INDUSTRIAL:
        h = 8 + rand() * 13
        kind = 3
        break
      default:
        h = 5 + rand() * 7
        kind = 2
    }

    const tint = rand()
    city.buildings.push({ x: lot.x, z: lot.z, w, d, h, y: 0, rot: 0, district, tint, kind })

    // Setbacks give towers a stepped silhouette.
    if (kind === 0 && h > 70) {
      let cw = w
      let cd = d
      let cy = h
      const steps = 1 + (rand() < 0.55 ? 1 : 0)
      for (let s = 0; s < steps; s++) {
        cw *= 0.62 + rand() * 0.14
        cd *= 0.62 + rand() * 0.14
        const sh = h * (0.16 + rand() * 0.2)
        city.buildings.push({
          x: lot.x,
          z: lot.z,
          w: cw,
          d: cd,
          h: sh,
          y: cy,
          rot: 0,
          district,
          tint,
          kind: 0,
        })
        cy += sh
      }
      if (rand() < 0.5) {
        city.buildings.push({
          x: lot.x,
          z: lot.z,
          w: 1.1,
          d: 1.1,
          h: 8 + rand() * 22,
          y: cy,
          rot: 0,
          district,
          tint,
          kind: 5,
        })
      }
    }

    if (district === D.SUBURB || district === D.RESIDENTIAL) {
      if (rand() < 0.5) {
        city.trees.push({
          x: lot.x + (rand() - 0.5) * lot.w,
          z: lot.z + (rand() - 0.5) * lot.d,
          rot: rand() * 6.28,
          scale: 0.7 + rand() * 0.6,
          kind: 0,
        })
      }
    }

    // Neon signage climbs the commercial strip and downtown façades.
    if ((district === D.COMMERCIAL || district === D.DOWNTOWN) && rand() < 0.42) {
      city.neons.push({
        x: lot.x,
        z: lot.z,
        rot: Math.floor(rand() * 4) * (Math.PI / 2),
        scale: Math.min(w, d),
        kind: Math.floor(rand() * 6),
      })
    }
  }
}

/* ------------------------------------------------------------------ build */

let cached: CityData | null = null

export function buildCity(): CityData {
  if (cached) return cached
  const rand = mulberry(SEED)

  const districts = new Uint8Array(GN * GN)
  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) districts[j * GN + i] = districtFor(i, j)
  }

  const city: CityData = {
    districts,
    buildings: [],
    palms: [],
    trees: [],
    lamps: [],
    neons: [],
    boxes: [],
    nodes: [],
    nodeIndex: new Int32Array(GN * GN).fill(-1),
    spawns: [],
    helipads: [],
    moorings: [],
    landmarks: [],
  }

  const isLand = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < GN && j < GN && districts[j * GN + i] !== D.WATER

  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) {
      const dist = districts[j * GN + i]
      if (dist === D.WATER || dist === D.BRIDGE) continue
      buildBlock(i, j, dist, city, rand)

      // Street furniture on the two road-facing corners of every block.
      const ox = cellToWorld(i) + ROAD
      const oz = cellToWorld(j) + ROAD
      for (let k = 0; k < 3; k++) {
        city.lamps.push({ x: ox - 2.2, z: oz + 6 + k * 22, rot: 0, scale: 1, kind: 0 })
        city.lamps.push({ x: ox + 6 + k * 22, z: oz - 2.2, rot: Math.PI / 2, scale: 1, kind: 0 })
      }
      if (dist !== D.INDUSTRIAL && dist !== D.AIRPORT) {
        city.spawns.push({ x: ox + 4 + rand() * (BLOCK - 8), z: oz - ROAD * 0.55 })
      }
    }
  }

  // Airport runway markers stand in for taxiway lighting.
  for (let k = 0; k < 40; k++) {
    city.lamps.push({
      x: cellToWorld(2) + 20 + k * 14,
      z: cellToWorld(6) - 10,
      rot: 0,
      scale: 0.75,
      kind: 1,
    })
  }

  /* helipads: the airport apron plus every park with room to set down ------ */
  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) {
      const d = districts[j * GN + i]
      // Only real open ground. Fixed coordinates would happily land in the bay.
      if (d !== D.AIRPORT && d !== D.PARK) continue
      if (d === D.PARK && (i * 7 + j * 13) % 3 !== 0) continue
      const px = cellToWorld(i) + ROAD + BLOCK * 0.5
      const pz = cellToWorld(j) + ROAD + BLOCK * 0.5
      // Parks can carry trees; only keep pads with real clearance.
      let clear = true
      for (const b of city.buildings) {
        if (b.y > 0) continue
        if (Math.abs(b.x - px) < b.w / 2 + 6 && Math.abs(b.z - pz) < b.d / 2 + 6) {
          clear = false
          break
        }
      }
      if (clear) city.helipads.push({ x: px, z: pz })
    }
  }

  /* moorings: water cells that touch a built block ------------------------- */
  for (let j = 1; j < GN - 1; j++) {
    for (let i = 1; i < GN - 1; i++) {
      if (districts[j * GN + i] !== D.WATER) continue
      const neighbours: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      for (const [di, dj] of neighbours) {
        if (!isLand(i + di, j + dj)) continue
        // Sit just off the quay, facing open water.
        city.moorings.push({
          x: cellToWorld(i) + CELL * 0.5 - di * CELL * 0.24,
          z: cellToWorld(j) + CELL * 0.5 - dj * CELL * 0.24,
          heading: Math.atan2(-di, -dj),
        })
        break
      }
    }
  }

  /* road graph ---------------------------------------------------------- */
  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) {
      const active = isLand(i, j) || isLand(i - 1, j) || isLand(i, j - 1) || isLand(i - 1, j - 1)
      if (!active) continue
      city.nodeIndex[j * GN + i] = city.nodes.length
      city.nodes.push({
        i,
        j,
        x: nodePos(i),
        z: nodePos(j),
        links: [],
        light: (i + j) % 2,
      })
    }
  }
  for (const n of city.nodes) {
    const { i, j } = n
    // East edge: flanked by cells (i, j-1) and (i, j).
    const east = city.nodeIndex[j * GN + (i + 1)] ?? -1
    if (i + 1 < GN && east >= 0 && (isLand(i, j - 1) || isLand(i, j))) {
      n.links.push(east)
      city.nodes[east].links.push(city.nodeIndex[j * GN + i])
    }
    const south = j + 1 < GN ? city.nodeIndex[(j + 1) * GN + i] : -1
    if (south >= 0 && (isLand(i - 1, j) || isLand(i, j))) {
      n.links.push(south)
      city.nodes[south].links.push(city.nodeIndex[j * GN + i])
    }
  }

  /* collision boxes ------------------------------------------------------ */
  for (const b of city.buildings) {
    if (b.y > 0) continue // stacked setbacks share the base footprint
    city.boxes.push({ x: b.x, z: b.z, hw: b.w / 2, hd: b.d / 2, h: b.h })
  }

  /* landmarks ------------------------------------------------------------ */
  const tallest = [...city.buildings].sort((a, b) => b.h + b.y - (a.h + a.y)).slice(0, 3)
  const names = ['Vercetti Tower', 'The Obelisk', 'Sunfall Plaza']
  tallest.forEach((b, k) => city.landmarks.push({ x: b.x, z: b.z, name: names[k], kind: 0 }))

  cached = city
  return city
}

/* ------------------------------------------------------- spatial queries */

const CELLS_PER_BUCKET = 1
let buckets: Int32Array[] | null = null

function ensureBuckets(city: CityData) {
  if (buckets) return buckets
  const b: Int32Array[] = []
  const lists: number[][] = Array.from({ length: GN * GN }, () => [])
  city.boxes.forEach((box, idx) => {
    const i0 = Math.max(0, Math.floor((box.x - box.hw + HALF) / CELL))
    const i1 = Math.min(GN - 1, Math.floor((box.x + box.hw + HALF) / CELL))
    const j0 = Math.max(0, Math.floor((box.z - box.hd + HALF) / CELL))
    const j1 = Math.min(GN - 1, Math.floor((box.z + box.hd + HALF) / CELL))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lists[j * GN + i].push(idx)
  })
  for (const l of lists) b.push(Int32Array.from(l))
  buckets = b
  return b
}

/** Building indices whose footprint may overlap the given world position. */
export function boxesNear(city: CityData, x: number, z: number): Int32Array {
  const bk = ensureBuckets(city)
  const i = Math.floor((x + HALF) / CELL)
  const j = Math.floor((z + HALF) / CELL)
  if (i < 0 || j < 0 || i >= GN || j >= GN) return EMPTY
  return bk[j * GN + i * CELLS_PER_BUCKET]
}

const EMPTY = new Int32Array(0)

export const enum Surface {
  Water = 0,
  Road = 1,
  Block = 2,
}

/**
 * What is actually underfoot at this position.
 *
 * A carriageway runs along the west and north edge of every cell, so a road can
 * legitimately sit inside a cell the district map calls water — it is the strip
 * flanking a land block. `districtAt` cannot tell those apart, which is why
 * anything asking "am I over water?" must ask here instead.
 *
 * This must stay in lockstep with the discard rules in the ground shader
 * (`createGroundMaterial`), or the player will drown on visible tarmac.
 */
export function surfaceAt(city: CityData, x: number, z: number): Surface {
  const gx = (x + HALF) / CELL
  const gz = (z + HALF) / CELL
  const i = Math.floor(gx)
  const j = Math.floor(gz)
  const fx = (gx - i) * CELL
  const fz = (gz - j) * CELL

  const land = (a: number, b: number) =>
    a >= 0 && b >= 0 && a < GN && b < GN && city.districts[b * GN + a] !== D.WATER

  const here = land(i, j)
  const roadX = fx < ROAD
  const roadZ = fz < ROAD

  if (roadX && roadZ) {
    return here || land(i - 1, j) || land(i, j - 1) || land(i - 1, j - 1) ? Surface.Road : Surface.Water
  }
  if (roadX) return here || land(i - 1, j) ? Surface.Road : Surface.Water
  if (roadZ) return here || land(i, j - 1) ? Surface.Road : Surface.Water
  return here ? Surface.Block : Surface.Water
}

/** True when there is no ground here at all — open water. */
export const overWater = (city: CityData, x: number, z: number) =>
  surfaceAt(city, x, z) === Surface.Water

export function districtAt(city: CityData, x: number, z: number): number {
  const i = Math.floor((x + HALF) / CELL)
  const j = Math.floor((z + HALF) / CELL)
  if (i < 0 || j < 0 || i >= GN || j >= GN) return D.WATER
  return city.districts[j * GN + i]
}

/** True when the position sits on tarmac rather than inside a block. */
export function onRoad(x: number, z: number): boolean {
  const fx = ((x + HALF) % CELL + CELL) % CELL
  const fz = ((z + HALF) % CELL + CELL) % CELL
  return fx < ROAD || fz < ROAD
}

/** Nearest road-graph node to a world position. */
export function nearestNode(city: CityData, x: number, z: number): number {
  let best = -1
  let bestD = Infinity
  const ci = Math.round((x + HALF - ROAD / 2) / CELL)
  const cj = Math.round((z + HALF - ROAD / 2) / CELL)
  for (let j = cj - 2; j <= cj + 2; j++) {
    for (let i = ci - 2; i <= ci + 2; i++) {
      if (i < 0 || j < 0 || i >= GN || j >= GN) continue
      const idx = city.nodeIndex[j * GN + i]
      if (idx < 0) continue
      const n = city.nodes[idx]
      if (!n.links.length) continue
      const d = (n.x - x) ** 2 + (n.z - z) ** 2
      if (d < bestD) {
        bestD = d
        best = idx
      }
    }
  }
  if (best < 0) {
    for (let k = 0; k < city.nodes.length; k++) {
      const n = city.nodes[k]
      if (!n.links.length) continue
      const d = (n.x - x) ** 2 + (n.z - z) ** 2
      if (d < bestD) {
        bestD = d
        best = k
      }
    }
  }
  return best
}

/**
 * A drivable point of the road network within [minDist, maxDist] of `awayFrom`.
 *
 * When nothing satisfies the band — a tight range in a sparse part of the map —
 * this returns the node that misses it by the least, rather than an arbitrary
 * one. The old fallback could answer a request for "12 to 60 metres" with a node
 * over a kilometre away, which silently produced unreachable mission objectives
 * and incidents nobody could respond to.
 */
export function randomRoadPoint(
  city: CityData,
  awayFrom?: { x: number; z: number },
  minDist = 0,
  maxDist = Infinity,
): { x: number; z: number } {
  let best: RoadNode | null = null
  let bestMiss = Infinity

  for (let attempt = 0; attempt < 160; attempt++) {
    const n = city.nodes[(Math.random() * city.nodes.length) | 0]
    if (!n || !n.links.length) continue
    if (!awayFrom) return { x: n.x, z: n.z }

    const d = Math.hypot(n.x - awayFrom.x, n.z - awayFrom.z)
    if (d >= minDist && d <= maxDist) return { x: n.x, z: n.z }

    const miss = d < minDist ? minDist - d : d - maxDist
    if (miss < bestMiss) {
      bestMiss = miss
      best = n
    }
  }

  if (best) return { x: best.x, z: best.z }
  const any = city.nodes.find((v) => v.links.length)!
  return { x: any.x, z: any.z }
}
