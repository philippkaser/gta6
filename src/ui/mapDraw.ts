import { BLOCK, CELL, D, GN, HALF, ROAD, cellToWorld } from '../game/config'
import { VEHICLES, domainOf } from '../game/defs'
import type { World } from '../game/world/runtime'

const DISTRICT_FILL: Record<number, string> = {
  [D.WATER]: '#050b18',
  [D.BEACH]: '#5d5335',
  [D.SUBURB]: '#2a2f38',
  [D.RESIDENTIAL]: '#332c33',
  [D.COMMERCIAL]: '#3a2a44',
  [D.DOWNTOWN]: '#2b3550',
  [D.INDUSTRIAL]: '#33302a',
  [D.PARK]: '#1c3320',
  [D.AIRPORT]: '#2e3138',
  [D.BRIDGE]: '#1b1f2a',
}

const ROAD_FILL = '#161a24'

export interface MapView {
  cx: number
  cz: number
  scale: number // pixels per world metre
  rotation: number // radians; 0 = north up
  size: number
  round: boolean
}

export function renderMap(ctx: CanvasRenderingContext2D, w: World, view: MapView) {
  const { size, scale, rotation, cx, cz } = view
  const half = size / 2
  ctx.save()
  ctx.clearRect(0, 0, size, size)

  if (view.round) {
    ctx.beginPath()
    ctx.arc(half, half, half, 0, Math.PI * 2)
    ctx.clip()
  }

  ctx.fillStyle = '#040914'
  ctx.fillRect(0, 0, size, size)

  ctx.translate(half, half)
  ctx.rotate(rotation)
  ctx.scale(scale, scale)
  ctx.translate(-cx, -cz)

  // Visible cell window.
  const reach = (half / scale) * 1.5
  const i0 = Math.max(0, Math.floor((cx - reach + HALF) / CELL))
  const i1 = Math.min(GN - 1, Math.ceil((cx + reach + HALF) / CELL))
  const j0 = Math.max(0, Math.floor((cz - reach + HALF) / CELL))
  const j1 = Math.min(GN - 1, Math.ceil((cz + reach + HALF) / CELL))

  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const d = w.city.districts[j * GN + i]
      if (d === D.WATER) continue
      const x = cellToWorld(i)
      const z = cellToWorld(j)
      ctx.fillStyle = ROAD_FILL
      ctx.fillRect(x, z, CELL, CELL)
      if (d !== D.BRIDGE) {
        ctx.fillStyle = DISTRICT_FILL[d] ?? '#262a33'
        ctx.fillRect(x + ROAD, z + ROAD, BLOCK, BLOCK)
      }
    }
  }

  ctx.restore()

  // ---- blips, drawn in screen space so they never scale oddly
  const project = (x: number, z: number) => {
    const dx = x - cx
    const dz = z - cz
    const c = Math.cos(rotation)
    const s = Math.sin(rotation)
    return [half + (dx * c - dz * s) * scale, half + (dx * s + dz * c) * scale] as const
  }

  const dot = (x: number, z: number, r: number, color: string, glow = false) => {
    const [px, pz] = project(x, z)
    if (px < -12 || pz < -12 || px > size + 12 || pz > size + 12) return
    if (glow) {
      ctx.shadowColor = color
      ctx.shadowBlur = 8
    }
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(px, pz, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.shadowBlur = 0
  }

  for (const p of w.pickups) {
    if (!p.alive) continue
    if (p.kind === 'sigil') dot(p.x, p.z, 2, '#ff40d0')
    else if (p.kind === 'mission') dot(p.x, p.z, 2.5, '#ffd93d')
    else if (p.kind === 'weapon' && scale > 0.5) dot(p.x, p.z, 2, '#ff8c3d')
  }

  for (const m of w.markers) {
    const color =
      m.kind === 'objective' ? '#ffd93d' :
      m.kind === 'mission' ? '#ff2d9b' :
      m.kind === 'activity' ? '#7dff9a' :
      m.kind === 'shop' ? '#8fb8ff' : '#8fb8ff'
    const [px, pz] = project(m.x, m.z)
    if (px < -20 || pz < -20 || px > size + 20 || pz > size + 20) continue
    ctx.fillStyle = color
    ctx.shadowColor = color
    ctx.shadowBlur = 10
    ctx.beginPath()
    ctx.moveTo(px, pz - 6)
    ctx.lineTo(px + 5, pz + 4)
    ctx.lineTo(px - 5, pz + 4)
    ctx.closePath()
    ctx.fill()
    ctx.shadowBlur = 0
  }

  for (const v of w.vehicles) {
    if (!v.alive || v.id === w.player.inVehicle) continue
    const domain = domainOf(VEHICLES[v.def])
    if (domain === 'air') {
      // Aircraft get a ring so they read as "above you", not "in your way".
      const [px, pz] = project(v.x, v.z)
      if (px > -12 && pz > -12 && px < size + 12 && pz < size + 12) {
        ctx.strokeStyle = v.chasing ? '#4aa8ff' : '#cfe4ff'
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.arc(px, pz, 4.2, 0, Math.PI * 2)
        ctx.stroke()
      }
      continue
    }
    if (v.chasing) dot(v.x, v.z, 2.6, '#4aa8ff', true)
    else if (v.role === 'mission') dot(v.x, v.z, 2.6, '#ff8a3d', true)
    else if (domain === 'water') dot(v.x, v.z, 2.2, '#6fe8d0')
    else if (scale > 0.25) dot(v.x, v.z, 1.6, 'rgba(210,220,240,0.55)')
  }

  if (scale > 0.4) {
    for (const p of w.peds) {
      if (!p.alive || p.state === 'dead') continue
      if (p.isCop) dot(p.x, p.z, 1.6, '#6fd0ff')
      else if (p.hostile) dot(p.x, p.z, 1.6, '#ff6a5c')
    }
  }

  // Player arrow.
  const [px, pz] = project(w.player.x, w.player.z)
  const veh = w.player.inVehicle >= 0 ? w.vehicles[w.player.inVehicle] : null
  const heading = (veh ? veh.heading : w.player.heading) + rotation
  ctx.save()
  ctx.translate(px, pz)
  ctx.rotate(-heading)
  ctx.fillStyle = '#ffffff'
  ctx.shadowColor = '#22e6ff'
  ctx.shadowBlur = 12
  ctx.beginPath()
  ctx.moveTo(0, -8)
  ctx.lineTo(5.5, 6)
  ctx.lineTo(0, 3)
  ctx.lineTo(-5.5, 6)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  ctx.shadowBlur = 0

}

/** North indicator + wanted-level ring for the round minimap. */
export function renderMinimapRing(ctx: CanvasRenderingContext2D, size: number, wanted: number) {
  const half = size / 2
  ctx.save()
  ctx.strokeStyle = wanted > 0 ? '#ff3b6b' : 'rgba(140,210,255,0.35)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(half, half, half - 2, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}
