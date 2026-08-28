/** Global tuning constants for the world simulation. */

export const CELL = 76 // road strip + block, in metres
export const ROAD = 18 // width of the road strip that starts each cell
export const BLOCK = CELL - ROAD // buildable footprint of a cell
export const GN = 32 // cells per axis
export const WORLD = GN * CELL
export const HALF = WORLD / 2
export const SIDEWALK = 3.4
export const WATER_Y = -1.2

export const enum D {
  WATER = 0,
  BEACH = 1,
  SUBURB = 2,
  RESIDENTIAL = 3,
  COMMERCIAL = 4,
  DOWNTOWN = 5,
  INDUSTRIAL = 6,
  PARK = 7,
  AIRPORT = 8,
  BRIDGE = 9,
}

export const DISTRICT_NAMES: Record<number, string> = {
  [D.WATER]: 'Vice Bay',
  [D.BEACH]: 'Solano Beach',
  [D.SUBURB]: 'Palm Heights',
  [D.RESIDENTIAL]: 'Little Havana',
  [D.COMMERCIAL]: 'The Strip',
  [D.DOWNTOWN]: 'Vice Central',
  [D.INDUSTRIAL]: 'Port Vespucci',
  [D.PARK]: 'Alameda Park',
  [D.AIRPORT]: 'Escobar Intl.',
  [D.BRIDGE]: 'Causeway',
}

/** Convert a cell index to the world coordinate of its lower corner. */
export const cellToWorld = (i: number) => i * CELL - HALF
/** Convert a world coordinate to the cell index containing it. */
export const worldToCell = (x: number) => Math.floor((x + HALF) / CELL)
/** Centre of the road strip that opens cell `i`. */
export const nodePos = (i: number) => i * CELL - HALF + ROAD / 2

export const PLAYER = {
  walk: 4.2,
  run: 8.6,
  sprint: 12.4,
  accel: 46,
  radius: 0.62,
  height: 1.86,
  maxHealth: 100,
  maxArmor: 100,
  jump: 6.4,
}

export const GRAVITY = 24
export const FIXED_DT = 1 / 60
