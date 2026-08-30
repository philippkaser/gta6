import {
  BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, IcosahedronGeometry,
  Matrix4, PlaneGeometry, SphereGeometry,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { VehicleDef } from '../game/defs'

const m = new Matrix4()

function place(geo: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  if (rx) geo.applyMatrix4(m.makeRotationX(rx))
  if (ry) geo.applyMatrix4(m.makeRotationY(ry))
  if (rz) geo.applyMatrix4(m.makeRotationZ(rz))
  geo.applyMatrix4(m.makeTranslation(x, y, z))
  return geo
}

const merge = (parts: BufferGeometry[]) => {
  const g = mergeGeometries(parts, false)
  parts.forEach((p) => p.dispose())
  return g ?? new BufferGeometry()
}

export interface CarGeometry {
  body: BufferGeometry
  trim: BufferGeometry
  headlightOffsets: [number, number, number][]
  taillightOffsets: [number, number, number][]
  wheelOffsets: [number, number, number][]
  wheelRadius: number
  /** Rotor hubs, for rotorcraft only. */
  rotorMain?: [number, number, number]
  rotorTail?: [number, number, number]
  rotorSpan?: number
}

/** Rotor discs are shared across archetypes and scaled per aircraft. */
export function buildRotor(blades: number, span: number): BufferGeometry {
  const parts: BufferGeometry[] = []
  parts.push(place(new CylinderGeometry(0.13, 0.13, 0.34, 8), 0, 0, 0))
  for (let i = 0; i < blades; i++) {
    const blade = new BoxGeometry(0.17, 0.035, span)
    place(blade, 0, 0, span * 0.5)
    blade.applyMatrix4(m.makeRotationY((i / blades) * Math.PI * 2))
    parts.push(blade)
  }
  return merge(parts)
}

/** Rotorcraft: fuselage, glazed nose, tail boom and landing skids. */
function buildHelicopter(def: VehicleDef): CarGeometry {
  const L = def.len
  const W = def.wid
  const H = def.hgt
  const body: BufferGeometry[] = []
  const trim: BufferGeometry[] = []

  const bodyY = 1.15
  body.push(place(new BoxGeometry(W, H, L * 0.44), 0, bodyY, L * 0.04))
  body.push(place(new BoxGeometry(W * 0.82, H * 0.78, L * 0.16), 0, bodyY - H * 0.06, L * 0.3))
  // Tail boom and fin.
  body.push(place(new BoxGeometry(W * 0.26, H * 0.3, L * 0.5), 0, bodyY + H * 0.16, -L * 0.42))
  body.push(place(new BoxGeometry(W * 0.1, H * 0.85, L * 0.1), 0, bodyY + H * 0.62, -L * 0.62))
  body.push(place(new BoxGeometry(W * 0.5, H * 0.1, L * 0.07), 0, bodyY + H * 0.3, -L * 0.58))
  // Rotor mast.
  body.push(place(new BoxGeometry(0.22, 0.5, 0.22), 0, bodyY + H * 0.62, L * 0.02))

  // Glazed cockpit bubble.
  trim.push(place(new BoxGeometry(W * 0.86, H * 0.62, L * 0.2), 0, bodyY + H * 0.06, L * 0.26))
  trim.push(place(new BoxGeometry(W * 1.005, H * 0.34, L * 0.3), 0, bodyY + H * 0.14, L * 0.02))
  // Skids.
  for (const sx of [W * 0.42, -W * 0.42]) {
    trim.push(place(new CylinderGeometry(0.07, 0.07, L * 0.46, 6), sx, 0.12, 0, 0, 0, Math.PI / 2))
    trim.push(place(new BoxGeometry(0.09, 0.62, 0.09), sx, 0.45, L * 0.14))
    trim.push(place(new BoxGeometry(0.09, 0.62, 0.09), sx, 0.45, -L * 0.14))
  }

  return {
    body: merge(body),
    trim: merge(trim),
    headlightOffsets: [[0, bodyY - H * 0.3, L * 0.36]],
    taillightOffsets: [[0, bodyY + H * 0.9, -L * 0.62]],
    wheelOffsets: [],
    wheelRadius: def.wheelR,
    rotorMain: [0, bodyY + H * 0.86, L * 0.02],
    rotorTail: [W * 0.16, bodyY + H * 0.32, -L * 0.64],
    rotorSpan: L * 0.62,
  }
}

/** Planing hull with a raked bow and a small wheelhouse. */
function buildBoat(def: VehicleDef): CarGeometry {
  const L = def.len
  const W = def.wid
  const H = def.hgt
  const body: BufferGeometry[] = []
  const trim: BufferGeometry[] = []

  body.push(place(new BoxGeometry(W, H, L * 0.72), 0, 0, -L * 0.06))
  body.push(place(new BoxGeometry(W * 0.72, H * 0.9, L * 0.2), 0, H * 0.06, L * 0.4))
  body.push(place(new BoxGeometry(W * 0.4, H * 0.8, L * 0.12), 0, H * 0.12, L * 0.52))
  // Deck and wheelhouse.
  body.push(place(new BoxGeometry(W * 0.94, H * 0.14, L * 0.8), 0, H * 0.52, -L * 0.04))
  body.push(place(new BoxGeometry(W * 0.6, def.roof, L * def.cabin), 0, H * 0.55 + def.roof * 0.5, -L * 0.12))

  trim.push(place(new BoxGeometry(W * 0.61, def.roof * 0.55, L * def.cabin * 0.92), 0, H * 0.58 + def.roof * 0.5, -L * 0.1))
  trim.push(place(new BoxGeometry(W * 1.01, H * 0.16, L * 0.74), 0, H * 0.44, -L * 0.05))
  trim.push(place(new BoxGeometry(0.12, 0.9, 0.12), 0, H * 0.55 + def.roof, -L * 0.34))

  return {
    body: merge(body),
    trim: merge(trim),
    headlightOffsets: [[0, H * 0.6, L * 0.52]],
    taillightOffsets: [[0, H * 0.6, -L * 0.42]],
    wheelOffsets: [],
    wheelRadius: def.wheelR,
  }
}

/** Build a vehicle silhouette out of stacked boxes, shaped by the archetype. */
export function buildCar(def: VehicleDef): CarGeometry {
  if (def.domain === 'air') return buildHelicopter(def)
  if (def.domain === 'water') return buildBoat(def)

  const L = def.len
  const W = def.wid
  const H = def.hgt
  const R = def.wheelR
  const cabinLen = L * def.cabin
  const bodyY = R + H * 0.5 + 0.06
  const roofY = R + H + def.roof * 0.5 + 0.04
  const cabinZ = def.cls === 'van' || def.cls === 'bus' || def.cls === 'truck' ? L * 0.12 : -L * 0.06

  const body: BufferGeometry[] = []
  const trim: BufferGeometry[] = []

  // Main hull, slightly narrowed at the shoulders.
  body.push(place(new BoxGeometry(W, H, L * 0.99), 0, bodyY, 0))
  body.push(place(new BoxGeometry(W * 0.965, H * 0.62, L * 0.99), 0, bodyY + H * 0.42, 0))

  // Nose and tail wedges.
  if (def.cls !== 'bus' && def.cls !== 'van') {
    body.push(place(new BoxGeometry(W * 0.9, H * 0.5, L * 0.22), 0, bodyY - H * 0.22, L * 0.46))
    body.push(place(new BoxGeometry(W * 0.9, H * 0.42, L * 0.16), 0, bodyY - H * 0.2, -L * 0.47))
  }

  // Greenhouse.
  const cabW = def.cls === 'bus' || def.cls === 'truck' ? W * 0.98 : W * 0.86
  body.push(place(new BoxGeometry(cabW, def.roof, cabinLen), 0, roofY, cabinZ))
  if (def.cls !== 'bus' && def.cls !== 'truck' && def.cls !== 'van') {
    body.push(place(new BoxGeometry(cabW * 0.82, def.roof * 0.22, cabinLen * 0.78), 0, roofY + def.roof * 0.48, cabinZ))
  }

  // Glass: inset panes on all four sides of the greenhouse.
  const gy = roofY + def.roof * 0.06
  trim.push(place(new BoxGeometry(cabW * 1.008, def.roof * 0.62, cabinLen * 0.9), 0, gy, cabinZ))

  // Bumpers, sills, grille.
  trim.push(place(new BoxGeometry(W * 1.01, H * 0.34, 0.3), 0, bodyY - H * 0.22, L * 0.5))
  trim.push(place(new BoxGeometry(W * 1.01, H * 0.34, 0.3), 0, bodyY - H * 0.22, -L * 0.5))
  trim.push(place(new BoxGeometry(W * 1.03, H * 0.3, L * 0.72), 0, R * 0.55, 0))
  // Wheel arches.
  for (const sz of [L * 0.31, -L * 0.31]) {
    for (const sx of [W * 0.5, -W * 0.5]) {
      trim.push(place(new BoxGeometry(0.1, R * 1.15, R * 2.5), sx, R * 0.95, sz))
    }
  }

  if (def.cls === 'truck' || def.cls === 'bus') {
    // Box body behind the cab.
    body.push(place(new BoxGeometry(W * 0.99, H * 1.5, L * 0.5), 0, bodyY + H * 0.9, -L * 0.22))
  }
  if (def.emergency === 'police') {
    trim.push(place(new BoxGeometry(W * 0.62, 0.12, 0.34), 0, roofY + def.roof * 0.55, cabinZ + 0.1))
  }

  const inset = W * 0.5 - def.wheelInset - 0.02
  const axleF = L * 0.31
  const axleR = -L * 0.31

  return {
    body: merge(body),
    trim: merge(trim),
    headlightOffsets: [
      [W * 0.34, bodyY + H * 0.08, L * 0.5],
      [-W * 0.34, bodyY + H * 0.08, L * 0.5],
    ],
    taillightOffsets: [
      [W * 0.34, bodyY + H * 0.12, -L * 0.5],
      [-W * 0.34, bodyY + H * 0.12, -L * 0.5],
    ],
    wheelOffsets: [
      [inset, R, axleF],
      [-inset, R, axleF],
      [inset, R, axleR],
      [-inset, R, axleR],
    ],
    wheelRadius: R,
  }
}

/** A wheel: tyre plus a contrasting rim face. */
export function buildWheel(): { tyre: BufferGeometry; rim: BufferGeometry } {
  const tyre = new CylinderGeometry(1, 1, 0.52, 16, 1)
  tyre.applyMatrix4(m.makeRotationZ(Math.PI / 2))
  const rimParts: BufferGeometry[] = []
  for (const s of [0.27, -0.27]) {
    const disc = new CylinderGeometry(0.66, 0.66, 0.06, 12, 1)
    disc.applyMatrix4(m.makeRotationZ(Math.PI / 2))
    rimParts.push(place(disc, s, 0, 0))
  }
  for (let i = 0; i < 5; i++) {
    const spoke = new BoxGeometry(0.6, 0.14, 0.6)
    spoke.applyMatrix4(m.makeRotationX((i / 5) * Math.PI))
    rimParts.push(spoke)
  }
  return { tyre, rim: merge(rimParts) }
}

/* ------------------------------------------------------------ pedestrians */

export interface PedRig {
  torso: BufferGeometry
  head: BufferGeometry
  arm: BufferGeometry
  leg: BufferGeometry
}

export function buildPedRig(): PedRig {
  const torsoParts = [
    place(new BoxGeometry(0.44, 0.56, 0.25), 0, 0.28, 0),
    place(new BoxGeometry(0.5, 0.14, 0.28), 0, 0.5, 0),
    place(new BoxGeometry(0.38, 0.2, 0.24), 0, -0.02, 0),
  ]
  const headParts = [
    place(new SphereGeometry(0.125, 10, 8), 0, 0.13, 0),
    place(new BoxGeometry(0.17, 0.1, 0.19), 0, 0.05, 0.01),
  ]
  const arm = place(new BoxGeometry(0.11, 0.56, 0.12), 0, -0.28, 0)
  const leg = place(new BoxGeometry(0.145, 0.8, 0.15), 0, -0.4, 0)
  return { torso: merge(torsoParts), head: merge(headParts), arm, leg }
}

/* ------------------------------------------------------------------ props */

export function buildStreetLamp() {
  const parts = [
    place(new CylinderGeometry(0.09, 0.13, 7.4, 5), 0, 3.7, 0),
    place(new BoxGeometry(0.14, 0.14, 1.5), 0, 7.35, 0.7),
    place(new CylinderGeometry(0.42, 0.42, 0.14, 6), 0, 7.55, 0),
  ]
  return merge(parts)
}

export function buildLampHead() {
  const g = new BoxGeometry(0.52, 0.16, 0.86)
  return place(g, 0, 7.2, 1.3)
}

export function buildPalm() {
  const parts: BufferGeometry[] = []
  for (let i = 0; i < 7; i++) {
    const t = i / 7
    const seg = new CylinderGeometry(0.16 - t * 0.06, 0.2 - t * 0.06, 1.1, 6)
    parts.push(place(seg, Math.sin(t * 2.4) * 0.55, 0.55 + i * 1.05, Math.cos(t * 1.7) * 0.3))
  }
  return merge(parts)
}

export function buildPalmFronds() {
  const parts: BufferGeometry[] = []
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2
    const frond = new BoxGeometry(0.26, 0.05, 2.9)
    place(frond, 0, 0, 1.35)
    frond.applyMatrix4(m.makeRotationX(0.42 + (i % 3) * 0.16))
    frond.applyMatrix4(m.makeRotationY(a))
    parts.push(place(frond, Math.sin(6 / 7 * 2.4) * 0.55, 7.9, Math.cos(6 / 7 * 1.7) * 0.3))
  }
  return merge(parts)
}

export function buildTreeTrunk() {
  return place(new CylinderGeometry(0.16, 0.28, 3.2, 5), 0, 1.6, 0)
}

export function buildTreeCanopy() {
  const parts = [
    place(new IcosahedronGeometry(1.62, 0), 0, 4.1, 0),
    place(new IcosahedronGeometry(1.1, 0), 0.9, 3.4, 0.5),
    place(new IcosahedronGeometry(1.0, 0), -0.8, 3.6, -0.55),
  ]
  return merge(parts)
}

export function buildBench() {
  const parts = [
    place(new BoxGeometry(1.7, 0.09, 0.5), 0, 0.45, 0),
    place(new BoxGeometry(1.7, 0.5, 0.09), 0, 0.72, -0.22),
    place(new BoxGeometry(0.1, 0.45, 0.45), -0.7, 0.22, 0),
    place(new BoxGeometry(0.1, 0.45, 0.45), 0.7, 0.22, 0),
  ]
  return merge(parts)
}

export function buildNeonSign() {
  const g = new PlaneGeometry(1, 1)
  return g
}

export function buildTrafficLight() {
  const parts = [
    place(new CylinderGeometry(0.08, 0.1, 5.2, 6), 0, 2.6, 0),
    place(new BoxGeometry(0.12, 0.12, 2.4), 0, 5.1, 1.2),
    place(new BoxGeometry(0.34, 0.95, 0.3), 0, 4.75, 2.3),
  ]
  return merge(parts)
}

export function buildCone() {
  return place(new ConeGeometry(0.28, 0.72, 8), 0, 0.36, 0)
}

export function buildBillboardFrame() {
  const parts = [
    place(new BoxGeometry(0.3, 6, 0.3), -3.2, 3, 0),
    place(new BoxGeometry(0.3, 6, 0.3), 3.2, 3, 0),
    place(new BoxGeometry(8, 0.3, 0.4), 0, 6, 0),
    place(new BoxGeometry(8, 0.3, 0.4), 0, 9.4, 0),
  ]
  return merge(parts)
}

/** Simple quad used for particles, tracers, markers and light glows. */
export const unitQuad = () => new PlaneGeometry(1, 1)
export const unitBox = () => new BoxGeometry(1, 1, 1)
export const unitSphere = () => new SphereGeometry(0.5, 10, 8)
