/** Static content tables: vehicles, weapons, pedestrians, radio, missions. */

export type VehicleDomain = 'road' | 'air' | 'water'

export interface VehicleDef {
  name: string
  cls: 'compact' | 'sedan' | 'sports' | 'super' | 'muscle' | 'suv' | 'van' | 'truck' | 'bus' | 'bike' | 'service' | 'heli' | 'boat'
  /** Where it can travel. Drives the physics model that steps it. */
  domain?: VehicleDomain
  len: number
  wid: number
  hgt: number
  cabin: number // 0..1 fraction of length taken by the greenhouse
  roof: number // extra roof height
  power: number // m/s^2 at full throttle
  brake: number
  topSpeed: number // m/s
  grip: number
  mass: number
  health: number
  wheelR: number
  wheelInset: number
  emergency?: 'police' | 'medic' | 'fire'
  rare?: boolean
  price: number
}

export const VEHICLES: VehicleDef[] = [
  { name: 'Panto', cls: 'compact', len: 3.4, wid: 1.62, hgt: 0.78, cabin: 0.46, roof: 0.62, power: 8.5, brake: 15, topSpeed: 34, grip: 5.6, mass: 900, health: 780, wheelR: 0.31, wheelInset: 0.12, price: 6500 },
  { name: 'Sentinel', cls: 'sedan', len: 4.5, wid: 1.85, hgt: 0.76, cabin: 0.44, roof: 0.58, power: 10.5, brake: 17, topSpeed: 44, grip: 6.2, mass: 1400, health: 1000, wheelR: 0.34, wheelInset: 0.1, price: 18000 },
  { name: 'Cabrio LX', cls: 'sedan', len: 4.4, wid: 1.9, hgt: 0.7, cabin: 0.4, roof: 0.3, power: 11.5, brake: 18, topSpeed: 47, grip: 6.6, mass: 1320, health: 900, wheelR: 0.34, wheelInset: 0.08, price: 34000 },
  { name: 'Comet RS', cls: 'sports', len: 4.3, wid: 1.9, hgt: 0.62, cabin: 0.4, roof: 0.46, power: 15.5, brake: 22, topSpeed: 62, grip: 8.4, mass: 1250, health: 950, wheelR: 0.35, wheelInset: 0.05, price: 82000 },
  { name: 'Vulcar Nitro', cls: 'sports', len: 4.35, wid: 1.94, hgt: 0.6, cabin: 0.38, roof: 0.44, power: 16.8, brake: 23, topSpeed: 66, grip: 8.8, mass: 1200, health: 900, wheelR: 0.35, wheelInset: 0.04, price: 128000 },
  { name: 'Tempest X12', cls: 'super', len: 4.6, wid: 2.02, hgt: 0.52, cabin: 0.36, roof: 0.38, power: 21, brake: 27, topSpeed: 82, grip: 10.4, mass: 1150, health: 880, wheelR: 0.36, wheelInset: 0.02, rare: true, price: 640000 },
  { name: 'Aurora GT9', cls: 'super', len: 4.55, wid: 2.05, hgt: 0.5, cabin: 0.34, roof: 0.36, power: 23.5, brake: 29, topSpeed: 90, grip: 11.2, mass: 1100, health: 860, wheelR: 0.36, wheelInset: 0.02, rare: true, price: 1250000 },
  { name: 'Dominator', cls: 'muscle', len: 4.8, wid: 2.0, hgt: 0.7, cabin: 0.4, roof: 0.5, power: 17.5, brake: 18, topSpeed: 58, grip: 6.4, mass: 1700, health: 1250, wheelR: 0.37, wheelInset: 0.06, price: 56000 },
  { name: 'Ranger XL', cls: 'suv', len: 5.0, wid: 2.06, hgt: 1.0, cabin: 0.5, roof: 0.72, power: 11, brake: 17, topSpeed: 42, grip: 6.0, mass: 2300, health: 1500, wheelR: 0.42, wheelInset: 0.08, price: 42000 },
  { name: 'Burrito', cls: 'van', len: 5.3, wid: 2.1, hgt: 1.25, cabin: 0.28, roof: 0.85, power: 9, brake: 15, topSpeed: 38, grip: 5.2, mass: 2600, health: 1650, wheelR: 0.4, wheelInset: 0.1, price: 21000 },
  { name: 'Haulier', cls: 'truck', len: 7.2, wid: 2.5, hgt: 1.5, cabin: 0.3, roof: 1.1, power: 7.5, brake: 12, topSpeed: 33, grip: 4.6, mass: 6800, health: 2600, wheelR: 0.52, wheelInset: 0.12, price: 74000 },
  { name: 'Coast Transit', cls: 'bus', len: 9.0, wid: 2.6, hgt: 1.7, cabin: 0.2, roof: 1.2, power: 6.6, brake: 11, topSpeed: 30, grip: 4.4, mass: 9000, health: 3000, wheelR: 0.52, wheelInset: 0.12, price: 88000 },
  { name: 'Vespucci PD', cls: 'sedan', len: 4.7, wid: 1.95, hgt: 0.76, cabin: 0.44, roof: 0.58, power: 14.5, brake: 22, topSpeed: 56, grip: 7.8, mass: 1500, health: 1400, wheelR: 0.35, wheelInset: 0.08, emergency: 'police', price: 0 },
  { name: 'Interceptor V', cls: 'sports', len: 4.6, wid: 2.0, hgt: 0.64, cabin: 0.38, roof: 0.46, power: 19, brake: 25, topSpeed: 74, grip: 9.6, mass: 1400, health: 1500, wheelR: 0.36, wheelInset: 0.04, emergency: 'police', price: 0 },
  { name: 'Medivac', cls: 'service', len: 5.6, wid: 2.2, hgt: 1.3, cabin: 0.26, roof: 0.95, power: 10, brake: 17, topSpeed: 42, grip: 5.6, mass: 3000, health: 1800, wheelR: 0.42, wheelInset: 0.1, emergency: 'medic', price: 0 },
  { name: 'Pyre Engine', cls: 'service', len: 7.6, wid: 2.6, hgt: 1.6, cabin: 0.26, roof: 1.1, power: 8, brake: 14, topSpeed: 34, grip: 4.8, mass: 8000, health: 3200, wheelR: 0.52, wheelInset: 0.12, emergency: 'fire', price: 0 },

  // ---- air. `power` is climb authority, `grip` is yaw rate, `topSpeed` is level flight.
  { name: 'Skylift', cls: 'heli', domain: 'air', len: 9.2, wid: 2.4, hgt: 1.9, cabin: 0.42, roof: 0.5, power: 15, brake: 10, topSpeed: 52, grip: 1.5, mass: 2600, health: 1400, wheelR: 0.3, wheelInset: 0.4, rare: true, price: 480000 },
  { name: 'Vulture PD', cls: 'heli', domain: 'air', len: 9.6, wid: 2.5, hgt: 2.0, cabin: 0.4, roof: 0.5, power: 17, brake: 10, topSpeed: 58, grip: 1.7, mass: 2800, health: 1700, wheelR: 0.3, wheelInset: 0.4, emergency: 'police', price: 0 },

  // ---- water
  { name: 'Seabreeze', cls: 'boat', domain: 'water', len: 6.4, wid: 2.2, hgt: 0.9, cabin: 0.3, roof: 0.55, power: 9, brake: 6, topSpeed: 34, grip: 2.6, mass: 1800, health: 1000, wheelR: 0.2, wheelInset: 0.6, price: 92000 },
  { name: 'Harbour Runner', cls: 'boat', domain: 'water', len: 9.0, wid: 3.0, hgt: 1.3, cabin: 0.34, roof: 0.9, power: 6.5, brake: 5, topSpeed: 24, grip: 1.9, mass: 4200, health: 1600, wheelR: 0.2, wheelInset: 0.6, price: 138000 },
]

export const HELI_CIVILIAN = 16
export const HELI_POLICE = 17
export const BOAT_FAST = 18
export const BOAT_HEAVY = 19

export const domainOf = (def: VehicleDef): VehicleDomain => def.domain ?? 'road'

export const POLICE_CRUISER = 12
export const POLICE_INTERCEPTOR = 13

/** Civilian traffic pulls from this weighted subset. */
export const CIVILIAN_VEHICLES = [0, 0, 1, 1, 1, 2, 3, 4, 7, 8, 8, 9, 10, 11]

export const PAINTS: number[][] = [
  [0.82, 0.12, 0.22], [0.95, 0.44, 0.1], [0.98, 0.82, 0.16], [0.16, 0.62, 0.36],
  [0.1, 0.42, 0.86], [0.42, 0.18, 0.72], [0.9, 0.32, 0.62], [0.92, 0.92, 0.94],
  [0.08, 0.09, 0.11], [0.45, 0.47, 0.52], [0.12, 0.72, 0.72], [0.6, 0.16, 0.12],
  [0.98, 0.62, 0.72], [0.2, 0.24, 0.34], [0.76, 0.72, 0.6],
]

/* ---------------------------------------------------------------- weapons */

export interface WeaponDef {
  name: string
  slot: number
  damage: number
  rpm: number
  pellets: number
  spread: number
  range: number
  clip: number
  reload: number
  projectile?: 'rocket' | 'grenade'
  splash?: number
  melee?: boolean
  auto: boolean
  recoil: number
  icon: string
  price: number
  ammoPrice: number
}

export const WEAPONS: WeaponDef[] = [
  { name: 'Fists', slot: 0, damage: 14, rpm: 150, pellets: 1, spread: 0, range: 2.2, clip: Infinity, reload: 0, melee: true, auto: false, recoil: 0, icon: '✊', price: 0, ammoPrice: 0 },
  { name: 'Bat', slot: 0, damage: 34, rpm: 90, pellets: 1, spread: 0, range: 2.8, clip: Infinity, reload: 0, melee: true, auto: false, recoil: 0, icon: '🏏', price: 250, ammoPrice: 0 },
  { name: 'Pistol', slot: 1, damage: 26, rpm: 320, pellets: 1, spread: 0.014, range: 130, clip: 15, reload: 1.35, auto: false, recoil: 0.9, icon: '🔫', price: 900, ammoPrice: 60 },
  { name: 'Machine Pistol', slot: 1, damage: 17, rpm: 820, pellets: 1, spread: 0.038, range: 90, clip: 30, reload: 1.6, auto: true, recoil: 0.7, icon: '🔫', price: 3200, ammoPrice: 140 },
  { name: 'Sweeper', slot: 2, damage: 13, rpm: 85, pellets: 9, spread: 0.085, range: 45, clip: 8, reload: 2.6, auto: false, recoil: 2.6, icon: '💥', price: 5400, ammoPrice: 220 },
  { name: 'Carbine', slot: 3, damage: 31, rpm: 520, pellets: 1, spread: 0.019, range: 190, clip: 30, reload: 2.1, auto: true, recoil: 1.1, icon: '🎯', price: 9800, ammoPrice: 260 },
  { name: 'Marksman', slot: 4, damage: 115, rpm: 46, pellets: 1, spread: 0.0015, range: 500, clip: 8, reload: 2.9, auto: false, recoil: 3.4, icon: '🔭', price: 16500, ammoPrice: 420 },
  { name: 'Minigun', slot: 5, damage: 14, rpm: 1600, pellets: 1, spread: 0.05, range: 140, clip: 400, reload: 5, auto: true, recoil: 0.35, icon: '⚙️', price: 48000, ammoPrice: 900 },
  { name: 'RPG', slot: 6, damage: 220, rpm: 34, pellets: 1, spread: 0.004, range: 400, clip: 1, reload: 3.2, projectile: 'rocket', splash: 11, auto: false, recoil: 4, icon: '🚀', price: 62000, ammoPrice: 1600 },
  { name: 'Grenade', slot: 7, damage: 190, rpm: 55, pellets: 1, spread: 0.02, range: 40, clip: 1, reload: 1.1, projectile: 'grenade', splash: 10, auto: false, recoil: 0, icon: '💣', price: 7200, ammoPrice: 800 },
]

/* ------------------------------------------------------------------ radio */

export interface StationDef {
  name: string
  tag: string
  hue: number
  style: 'synth' | 'latin' | 'trap' | 'rock' | 'ambient' | 'talk'
  bpm: number
}

export const STATIONS: StationDef[] = [
  { name: 'RADIO OFF', tag: '', hue: 0, style: 'ambient', bpm: 0 },
  { name: 'Neon Horizon FM', tag: 'Retrowave & midnight drives', hue: 300, style: 'synth', bpm: 112 },
  { name: 'Costa Dorada', tag: 'Latin heat', hue: 32, style: 'latin', bpm: 96 },
  { name: 'Blvd 96.3', tag: 'Trap & bass', hue: 190, style: 'trap', bpm: 140 },
  { name: 'Rust Belt Rock', tag: 'Guitars, loud', hue: 12, style: 'rock', bpm: 128 },
  { name: 'Deep Current', tag: 'Ambient dub', hue: 210, style: 'ambient', bpm: 74 },
  { name: 'WCTL Talk', tag: 'Opinions, all of them', hue: 60, style: 'talk', bpm: 0 },
]

/* --------------------------------------------------------------- missions */

export type StageKind = 'goto' | 'kill' | 'race' | 'survive' | 'collect' | 'chase' | 'escape' | 'steal'

export interface StageDef {
  kind: StageKind
  label: string
  /** Marker radius, or count for kill/collect stages. */
  n?: number
  time?: number
  enemies?: number
  /** Number of checkpoints generated for race stages. */
  laps?: number
  vehicleRequired?: boolean
}

export interface MissionDef {
  id: string
  arc: string
  name: string
  brief: string
  payout: number
  requires?: string
  stages: StageDef[]
}

export const MISSIONS: MissionDef[] = [
  // -------- Arc I: Off the Boat
  { id: 'm1', arc: 'Off the Boat', name: 'Wheels Up', brief: "Lena needs a car that isn't hers. Grab one and bring it to the lot.", payout: 1200,
    stages: [ { kind: 'steal', label: 'Steal any vehicle' }, { kind: 'goto', label: 'Deliver to the lot', n: 9, vehicleRequired: true } ] },
  { id: 'm2', arc: 'Off the Boat', name: 'Courier Work', brief: 'Three drops, one clock. Do not stop for anybody.', payout: 2200, requires: 'm1',
    stages: [ { kind: 'goto', label: 'Drop 1', n: 8, time: 95, vehicleRequired: true }, { kind: 'goto', label: 'Drop 2', n: 8, time: 90, vehicleRequired: true }, { kind: 'goto', label: 'Drop 3', n: 8, time: 85, vehicleRequired: true } ] },
  { id: 'm3', arc: 'Off the Boat', name: 'Bad Debt', brief: "Marco stopped answering his phone. Go find out why, loudly.", payout: 3400, requires: 'm2',
    stages: [ { kind: 'goto', label: "Reach Marco's lockup", n: 10 }, { kind: 'kill', label: 'Clear the lockup', n: 5, enemies: 5 }, { kind: 'escape', label: 'Lose the heat', time: 90 } ] },

  // -------- Arc II: The Strip
  { id: 'm4', arc: 'The Strip', name: 'Neon Nights', brief: 'A street race down the whole strip. No brakes, no manners.', payout: 5000, requires: 'm3',
    stages: [ { kind: 'goto', label: 'Get to the start line', n: 9 }, { kind: 'race', label: 'Win the race', laps: 8, time: 200 } ] },
  { id: 'm5', arc: 'The Strip', name: 'House Rules', brief: 'The casino is skimming your cut. Take it back in cash.', payout: 7500, requires: 'm4',
    stages: [ { kind: 'goto', label: 'Enter the casino block', n: 10 }, { kind: 'kill', label: 'Drop the floor security', n: 7, enemies: 7 }, { kind: 'collect', label: 'Grab the cash bags', n: 4 }, { kind: 'escape', label: 'Get clear', time: 110 } ] },
  { id: 'm6', arc: 'The Strip', name: 'Repo Man', brief: 'Six cars on a list. The list is not negotiable.', payout: 6200, requires: 'm4',
    stages: [ { kind: 'chase', label: 'Ram the runner off the road' }, { kind: 'goto', label: 'Deliver the wreck', n: 9, vehicleRequired: true } ] },

  // -------- Arc III: Port Vespucci
  { id: 'm7', arc: 'Port Vespucci', name: 'Container Ninety', brief: 'One container, wrong manifest, very interested owners.', payout: 9000, requires: 'm5',
    stages: [ { kind: 'goto', label: 'Reach the docks', n: 12 }, { kind: 'kill', label: 'Clear the dock crew', n: 8, enemies: 8 }, { kind: 'collect', label: 'Tag the containers', n: 5 }, { kind: 'escape', label: 'Leave the port', time: 100 } ] },
  { id: 'm8', arc: 'Port Vespucci', name: 'Salt and Rust', brief: 'Hold the yard until the buyer lands. Everyone else wants it too.', payout: 11000, requires: 'm7',
    stages: [ { kind: 'goto', label: 'Reach the yard', n: 11 }, { kind: 'survive', label: 'Hold the yard', time: 120, enemies: 14 } ] },
  { id: 'm9', arc: 'Port Vespucci', name: 'Blue Lights', brief: 'A police impound run. Take back what they took.', payout: 13500, requires: 'm8',
    stages: [ { kind: 'goto', label: 'Reach the impound', n: 10 }, { kind: 'steal', label: 'Take the marked car' }, { kind: 'escape', label: 'Lose four stars', time: 150 } ] },

  // -------- Arc IV: The Last Sunset
  { id: 'm10', arc: 'The Last Sunset', name: 'Skyline', brief: 'The penthouse crew think they are untouchable. Correct them.', payout: 18000, requires: 'm9',
    stages: [ { kind: 'goto', label: 'Reach Vercetti Tower', n: 10 }, { kind: 'kill', label: 'Clear the roof team', n: 10, enemies: 10 }, { kind: 'escape', label: 'Get out of downtown', time: 120 } ] },
  { id: 'm11', arc: 'The Last Sunset', name: 'Causeway', brief: 'They run for the bridge at sundown. Meet them there.', payout: 22000, requires: 'm10',
    stages: [ { kind: 'goto', label: 'Reach the causeway', n: 12, time: 140, vehicleRequired: true }, { kind: 'chase', label: 'Stop the convoy' }, { kind: 'kill', label: 'Finish the crew', n: 8, enemies: 8 } ] },
  { id: 'm12', arc: 'The Last Sunset', name: 'Neon Horizon', brief: 'Everything you built, on one road, one last time.', payout: 50000, requires: 'm11',
    stages: [ { kind: 'goto', label: 'Reach the airfield', n: 12, time: 170, vehicleRequired: true }, { kind: 'survive', label: 'Hold the runway', time: 130, enemies: 18 }, { kind: 'escape', label: 'Disappear', time: 160 } ] },
]

export interface ActivityDef {
  id: string
  name: string
  desc: string
  kind: 'race' | 'rampage' | 'delivery' | 'vigilante' | 'taxi' | 'stunt' | 'survival'
  reward: number
}

export const ACTIVITIES: ActivityDef[] = [
  { id: 'a_race', name: 'Street Race', desc: 'Hit every checkpoint before the clock dies.', kind: 'race', reward: 4000 },
  { id: 'a_rampage', name: 'Rampage', desc: 'Two minutes. Maximum noise.', kind: 'rampage', reward: 3000 },
  { id: 'a_delivery', name: 'Courier Run', desc: 'Chained drops against a tight clock.', kind: 'delivery', reward: 2500 },
  { id: 'a_vigilante', name: 'Vigilante', desc: 'Take a cruiser and hunt the marked suspects.', kind: 'vigilante', reward: 3200 },
  { id: 'a_taxi', name: 'Cab Duty', desc: 'Fares, fast, no complaints about the driving.', kind: 'taxi', reward: 1800 },
  { id: 'a_stunt', name: 'Stunt Circuit', desc: 'Air time is the only score that counts.', kind: 'stunt', reward: 2600 },
  { id: 'a_survival', name: 'Last Stand', desc: 'Endless waves. Endless ammo. Good luck.', kind: 'survival', reward: 6000 },
]
