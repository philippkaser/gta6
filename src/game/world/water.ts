import { WATER_Y } from '../config'

/**
 * Surface height of the sea.
 *
 * These three wave trains must stay identical to the vertex displacement in
 * `createWaterMaterial`, or boats will float above or sink into the water they
 * are supposed to be riding.
 */
const D1X = 1 / Math.hypot(1, 0.4)
const D1Z = 0.4 / Math.hypot(1, 0.4)
const D2X = -0.6 / Math.hypot(0.6, 1)
const D2Z = 1 / Math.hypot(0.6, 1)
const D3X = 0.2 / Math.hypot(0.2, 1)
const D3Z = -1 / Math.hypot(0.2, 1)

export function waveHeight(x: number, z: number, time: number, weather: number): number {
  const amp = 0.22 + weather * 0.85
  return (
    Math.sin((x * D1X + z * D1Z) * 0.055 + time * 1.1) * amp +
    Math.sin((x * D2X + z * D2Z) * 0.091 + time * 1.6) * amp * 0.55 +
    Math.sin((x * D3X + z * D3Z) * 0.21 + time * 2.4) * amp * 0.22
  )
}

/** World-space Y of the sea surface at a point. */
export const seaLevelAt = (x: number, z: number, time: number, weather: number) =>
  WATER_Y + waveHeight(x, z, time, weather)
