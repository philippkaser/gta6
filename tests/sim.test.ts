/**
 * Headless simulation tests. The game layer has no React or Three.js imports,
 * so the whole world can be stepped and asserted on directly.
 */
import { describe, expect, test } from 'bun:test'
import {
  boxesNear, buildCity, districtAt, nearestNode, onRoad, overWater, randomRoadPoint, surfaceAt, Surface,
} from '../src/game/world/city'
import { circleBlocked, sidewalkNear } from '../src/game/systems/collision'
import { createWorld, freeVehicle, getWorld, type Vehicle, type World } from '../src/game/world/runtime'
import {
  flashProfile, respawnPlayer, seedCollectibles, seedPickups, seedWeapons, stepGame,
  type EngineCallbacks,
} from '../src/game/engine'
import { enterVehicle } from '../src/game/systems/player'
import { resetVehicle } from '../src/game/systems/traffic'
import { spawnPed, damagePed } from '../src/game/systems/peds'
import { seaLevelAt, waveHeight } from '../src/game/world/water'
import { explode } from '../src/game/systems/combat'
import { damageVehicle, stepVehicle } from '../src/game/systems/vehicles'
import { startMission } from '../src/game/systems/missions'
import { refreshWorldMarkers } from '../src/game/systems/missions'
import { input } from '../src/game/input'
import { forwardX, forwardZ, rightX, rightZ } from '../src/game/heading'
import {
  PARTICLE_KINDS, WARMUP_TAG, clearWarmupScene, stageWarmupScene,
} from '../src/game/warmup'
import { CELL, D, WATER_Y, WORLD } from '../src/game/config'
import {
  BOAT_FAST, HELI_CIVILIAN, MISSIONS, VEHICLES, WEAPONS, domainOf,
} from '../src/game/defs'
import { FOE_PLAYER, Faction, factionsHostile, spawnSkid } from '../src/game/world/runtime'
import { stepVehicleAny } from '../src/game/systems/vehicles'
import { activeIncidents, resetIncidents } from '../src/game/systems/events'

const noopCallbacks = (): EngineCallbacks => ({
  objective: () => {},
  notify: () => {},
  say: () => {},
  money: () => {},
  completed: () => {},
  missionState: () => {},
  sigil: () => {},
  openShop: () => {},
})

function freshWorld(): World {
  const city = buildCity()
  const w = createWorld(city)
  const road = randomRoadPoint(city, { x: 0, z: 0 }, 0, 300)
  const start = sidewalkNear(city, road.x, road.z)
  w.player.x = start.x
  w.player.z = start.z
  return w
}

function run(seconds: number, cb = noopCallbacks(), completed: string[] = []) {
  const steps = Math.ceil(seconds / (1 / 30))
  for (let i = 0; i < steps; i++) stepGame(1 / 30, cb, completed, [])
}

/** Deterministic car placement — spawnTrafficCar deliberately refuses spots the
 *  player can see, which makes it unsuitable for assertions. */
function placeCar(w: World, def: number, x: number, z: number): Vehicle {
  const v = freeVehicle(w)
  if (!v) throw new Error('vehicle pool exhausted')
  resetVehicle(v, def)
  v.role = 'parked'
  v.x = x
  v.z = z
  v.heading = 0
  return v
}

/** A car sitting on open tarmac, aimed down the street — for physics assertions
 *  that must not be spoiled by a building push-out. */
function placeCarOnRoad(w: World, def: number): Vehicle {
  for (const node of w.city.nodes) {
    if (!node.links.length) continue
    const target = w.city.nodes[node.links[0]]
    if (circleBlocked(w.city, node.x, node.z, 3)) continue
    const v = placeCar(w, def, node.x, node.z)
    v.heading = Math.atan2(target.x - node.x, target.z - node.z)
    return v
  }
  throw new Error('no clear road position found')
}

function resetInput() {
  input.forward = 0
  input.right = 0
  input.fire = false
  input.aim = false
  input.jump = false
  input.sprint = false
  input.handbrake = false
  input.reload = false
  input.crouch = false
  input.lookX = 0
  input.lookY = 0
}

describe('city generation', () => {
  const city = buildCity()

  test('produces a substantial, deterministic city', () => {
    expect(city.buildings.length).toBeGreaterThan(3000)
    expect(city.boxes.length).toBeGreaterThan(3000)
    expect(city.nodes.length).toBeGreaterThan(400)
    expect(buildCity()).toBe(city) // cached, so every session shares one map
  })

  test('every road node is linked into the network', () => {
    const orphans = city.nodes.filter((n) => n.links.length === 0)
    expect(orphans.length).toBe(0)
  })

  test('the road graph is one connected component', () => {
    const seen = new Set<number>([0])
    const queue = [0]
    while (queue.length) {
      const at = queue.pop()!
      for (const l of city.nodes[at].links) {
        if (seen.has(l)) continue
        seen.add(l)
        queue.push(l)
      }
    }
    // Allow a couple of tiny islets cut off by the coastline.
    expect(seen.size).toBeGreaterThan(city.nodes.length * 0.9)
  })

  test('has land, water and every named district', () => {
    const present = new Set(city.districts)
    for (const d of [D.WATER, D.BEACH, D.SUBURB, D.RESIDENTIAL, D.COMMERCIAL, D.DOWNTOWN, D.INDUSTRIAL, D.PARK, D.AIRPORT, D.BRIDGE]) {
      expect(present.has(d)).toBe(true)
    }
  })

  test('buildings sit inside the world and never in the road strip', () => {
    for (const b of city.buildings) {
      expect(Math.abs(b.x)).toBeLessThan(WORLD)
      expect(Math.abs(b.z)).toBeLessThan(WORLD)
      expect(b.h).toBeGreaterThan(0)
    }
    const onTarmac = city.buildings.filter((b) => onRoad(b.x, b.z))
    expect(onTarmac.length).toBe(0)
  })

  test('road points are on tarmac beside a built block', () => {
    for (let i = 0; i < 40; i++) {
      const p = randomRoadPoint(city, { x: 0, z: 0 }, 0, 1e9)
      expect(onRoad(p.x, p.z)).toBe(true)
      // A carriageway may sit in a cell the district map calls water; what
      // matters is that at least one of the four cells meeting at the junction
      // is land, which is exactly the rule the road graph is built on.
      const quadrants = [
        districtAt(city, p.x, p.z),
        districtAt(city, p.x - CELL, p.z),
        districtAt(city, p.x, p.z - CELL),
        districtAt(city, p.x - CELL, p.z - CELL),
      ]
      expect(quadrants.some((d) => d !== D.WATER)).toBe(true)
    }
  })
})

describe('shader warm-up', () => {
  test('stages every archetype, particle kind and effect pool', () => {
    const w = freshWorld()
    const before = w.vehicles.filter((v) => v.alive).length
    stageWarmupScene(w)

    // Every vehicle archetype must appear, or its shader compiles mid-play.
    const staged = new Set(w.vehicles.filter((v) => v.alive).map((v) => v.def))
    for (let def = 0; def < VEHICLES.length; def++) expect(staged.has(def)).toBe(true)

    const kinds = new Set(w.particles.filter((p) => p.alive).map((p) => p.kind))
    for (const kind of PARTICLE_KINDS) expect(kinds.has(kind)).toBe(true)

    expect(w.peds.filter((p) => p.alive).length).toBeGreaterThan(0)
    expect(w.tracers.some((t) => t.alive)).toBe(true)
    expect(w.explosions.some((e) => e.t >= 0)).toBe(true)
    expect(w.pickups.some((p) => p.tag === WARMUP_TAG)).toBe(true)
    expect(w.markers.some((m) => m.id === WARMUP_TAG)).toBe(true)

    clearWarmupScene(w)
    expect(w.vehicles.filter((v) => v.alive).length).toBeLessThanOrEqual(before)
    expect(w.particles.some((p) => p.alive)).toBe(false)
    expect(w.pickups.some((p) => p.tag === WARMUP_TAG)).toBe(false)
    expect(w.markers.some((m) => m.id === WARMUP_TAG)).toBe(false)
  })

  test('the staged scene leaves the world runnable', () => {
    const w = freshWorld()
    stageWarmupScene(w)
    clearWarmupScene(w)
    resetInput()
    run(5)
    expect(w.player.health).toBeGreaterThan(0)
    expect(Number.isFinite(w.player.x)).toBe(true)
  })
})

describe('heading convention', () => {
  test('right is perpendicular to forward, and to the actual right', () => {
    for (let k = 0; k < 8; k++) {
      const h = (k / 8) * Math.PI * 2
      const fx = forwardX(h)
      const fz = forwardZ(h)
      const rx = rightX(h)
      const rz = rightZ(h)
      expect(fx * rx + fz * rz).toBeCloseTo(0, 6) // perpendicular
      expect(Math.hypot(rx, rz)).toBeCloseTo(1, 6) // unit length
      // right = cross(forward, up) = (-forward.z, forward.x) in a Y-up world.
      expect(rx).toBeCloseTo(-fz, 6)
      expect(rz).toBeCloseTo(fx, 6)
    }
    // Facing +Z (heading 0), your right hand points down world -X.
    expect(forwardX(0)).toBeCloseTo(0, 6)
    expect(forwardZ(0)).toBeCloseTo(1, 6)
    expect(rightX(0)).toBeCloseTo(-1, 6)
    expect(rightZ(0)).toBeCloseTo(0, 6)
  })

  test('strafing right moves the player along the camera right vector', () => {
    const w = freshWorld()
    resetInput()
    w.player.inVehicle = -1
    // Face a direction with nothing to walk into, then strafe.
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const road = w.city.nodes[nearestNode(w.city, w.player.x, w.player.z)]
      w.player.x = road.x
      w.player.z = road.z
      w.player.vx = 0
      w.player.vz = 0
      w.cam.yaw = yaw
      const x0 = w.player.x
      const z0 = w.player.z
      input.right = 1
      run(1)
      input.right = 0
      const dx = w.player.x - x0
      const dz = w.player.z - z0
      const moved = Math.hypot(dx, dz)
      expect(moved).toBeGreaterThan(0.5)
      // Movement must line up with "right", not its opposite.
      const alignment = (dx * rightX(yaw) + dz * rightZ(yaw)) / moved
      expect(alignment).toBeGreaterThan(0.7)
    }
    resetInput()
  })

  test('positive steer turns a car to its right', () => {
    const w = freshWorld()
    const v = placeCarOnRoad(w, 3)
    v.occupant = 'player'
    v.throttle = 1
    for (let i = 0; i < 90; i++) stepVehicleAny(w, v, 1 / 60)

    const h0 = v.heading
    const forwardBefore: [number, number] = [forwardX(h0), forwardZ(h0)]
    const rightBefore: [number, number] = [rightX(h0), rightZ(h0)]
    v.steer = 1
    for (let i = 0; i < 45; i++) stepVehicleAny(w, v, 1 / 60)

    const forwardAfter: [number, number] = [forwardX(v.heading), forwardZ(v.heading)]
    // The nose must have swung toward the old right-hand direction.
    const swing = forwardAfter[0] * rightBefore[0] + forwardAfter[1] * rightBefore[1]
    expect(swing).toBeGreaterThan(0.02)
    expect(forwardAfter[0] * forwardBefore[0] + forwardAfter[1] * forwardBefore[1]).toBeGreaterThan(0)
  })

  test('traffic keeps to the right-hand lane', () => {
    const w = freshWorld()
    run(12)
    let correct = 0
    let counted = 0
    for (const v of w.vehicles) {
      if (!v.alive || v.role !== 'traffic' || v.to < 0 || Math.abs(v.speed) < 2) continue
      const target = w.city.nodes[v.to]
      const lane = w.city.nodes[v.from]
      if (!target || !lane) continue
      const dx = target.x - lane.x
      const dz = target.z - lane.z
      const len = Math.hypot(dx, dz) || 1
      const travel = Math.atan2(dx / len, dz / len)
      // Offset of the car from the road centreline, projected onto "right".
      const offX = v.x - (lane.x + (dx / len) * ((v.x - lane.x) * (dx / len) + (v.z - lane.z) * (dz / len)))
      const offZ = v.z - (lane.z + (dz / len) * ((v.x - lane.x) * (dx / len) + (v.z - lane.z) * (dz / len)))
      const side = offX * rightX(travel) + offZ * rightZ(travel)
      counted++
      if (side > 0) correct++
    }
    expect(counted).toBeGreaterThan(4)
    // Allow for cars mid-turn at junctions.
    expect(correct / counted).toBeGreaterThan(0.65)
  })
})

describe('regressions', () => {
  const city = buildCity()

  test('no two buildings share ground', () => {
    // Footprints used to be clamped up to a 5 m floor, which pushed small lots
    // straight through their neighbours.
    const byCell = new Map<string, typeof city.buildings>()
    for (const b of city.buildings) {
      if (b.y > 0) continue // stacked setbacks deliberately sit on their base
      const key = `${Math.floor(b.x / CELL)},${Math.floor(b.z / CELL)}`
      const list = byCell.get(key)
      if (list) list.push(b)
      else byCell.set(key, [b])
    }
    let overlaps = 0
    for (const list of byCell.values()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]
          const b = list[j]
          const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x)
          const oz = (a.d + b.d) / 2 - Math.abs(a.z - b.z)
          if (ox > 0.05 && oz > 0.05) overlaps++
        }
      }
    }
    expect(overlaps).toBe(0)
  })

  test('the surface test never calls a carriageway open water', () => {
    // Roads run through cells the district map calls water. Drowning on those
    // made a fifth of all start positions instantly fatal.
    for (const n of city.nodes) {
      if (!n.links.length) continue
      expect(surfaceAt(city, n.x, n.z)).toBe(Surface.Road)
      expect(overWater(city, n.x, n.z)).toBe(false)
    }
  })

  test('start positions are on dry pavement, clear of buildings', () => {
    for (let i = 0; i < 120; i++) {
      const road = randomRoadPoint(city, { x: 0, z: 0 }, 0, 1e9)
      const spot = sidewalkNear(city, road.x, road.z)
      expect(overWater(city, spot.x, spot.z)).toBe(false)
      expect(circleBlocked(city, spot.x, spot.z, 0.7)).toBe(false)
    }
  })

  test('an idle player survives a fresh spawn', () => {
    for (let session = 0; session < 12; session++) {
      const w = freshWorld()
      resetInput()
      run(10)
      expect(w.player.health).toBeGreaterThan(0)
      expect(w.player.dead).toBe(0)
    }
  })

  test('death fires once and hands back control', () => {
    const w = freshWorld()
    let deaths = 0
    const cb = noopCallbacks()
    cb.onDied = () => {
      deaths++
    }
    w.player.health = 0
    run(0.2, cb)
    expect(deaths).toBe(1)
    expect(w.player.dead).toBeGreaterThan(0)

    run(2, cb)
    expect(deaths).toBe(1) // never re-fires while dead

    respawnPlayer(w, false)
    expect(w.player.dead).toBe(0)
    expect(w.player.health).toBeGreaterThan(0)

    // Control is restored: the player responds to input again.
    resetInput()
    const x0 = w.player.x
    const z0 = w.player.z
    input.forward = 1
    run(3, cb)
    resetInput()
    expect(Math.hypot(w.player.x - x0, w.player.z - z0)).toBeGreaterThan(2)
  })

  test('dying inside a vehicle still respawns', () => {
    const w = freshWorld()
    let deaths = 0
    const cb = noopCallbacks()
    cb.onDied = () => {
      deaths++
    }
    const car = placeCar(w, 1, w.player.x + 2, w.player.z)
    enterVehicle(w, car.id)
    w.player.health = 0
    run(0.2, cb)
    expect(deaths).toBe(1)
    expect(w.player.inVehicle).toBe(-1)
  })
})

describe('traffic', () => {
  test('populates the streets and keeps the cars moving', () => {
    const w = freshWorld()
    run(12)
    const alive = w.vehicles.filter((v) => v.alive)
    expect(alive.length).toBeGreaterThan(12)

    const driving = alive.filter((v) => v.role === 'traffic')
    expect(driving.length).toBeGreaterThan(6)
    const moving = driving.filter((v) => Math.abs(v.speed) > 1)
    expect(moving.length).toBeGreaterThan(driving.length * 0.4)
  })

  test('AI cars stay on the road network', () => {
    const w = freshWorld()
    run(14)
    const driving = w.vehicles.filter((v) => v.alive && v.role === 'traffic')
    expect(driving.length).toBeGreaterThan(4)

    // A road strip can legitimately sit in a cell the district map calls water
    // (it is the carriageway flanking a land block), so measure against the
    // graph instead: every car must be close to the network it is following.
    for (const v of driving) {
      const n = w.city.nodes[nearestNode(w.city, v.x, v.z)]
      expect(Math.hypot(n.x - v.x, n.z - v.z)).toBeLessThan(90)
    }
    const onTarmac = driving.filter((v) => onRoad(v.x, v.z))
    expect(onTarmac.length).toBeGreaterThan(driving.length * 0.6)
  })
})

describe('pedestrians', () => {
  test('spawn near the player and walk', () => {
    const w = freshWorld()
    run(12)
    const alive = w.peds.filter((p) => p.alive && p.state !== 'dead')
    expect(alive.length).toBeGreaterThan(6)
    expect(alive.some((p) => p.speed > 0.4)).toBe(true)
  })

  test('die when damaged enough and raise heat', () => {
    const w = freshWorld()
    const ped = spawnPed(w, w.player.x + 6, w.player.z + 6)
    expect(ped).not.toBeNull()
    const before = w.wantedHeat
    damagePed(w, ped!, 500, true)
    expect(ped!.state).toBe('dead')
    expect(w.wantedHeat).toBeGreaterThan(before)
  })
})

describe('vehicle physics', () => {
  test('accelerates, steers and respects a top speed', () => {
    const w = freshWorld()
    const v = placeCarOnRoad(w, 3)
    v.occupant = 'player'
    v.from = -1
    v.to = -1
    v.throttle = 1
    v.steer = 0
    v.speed = 0
    v.vx = 0
    v.vz = 0

    for (let i = 0; i < 240; i++) stepVehicle(w, v, 1 / 60)
    expect(v.speed).toBeGreaterThan(8)
    expect(v.speed).toBeLessThanOrEqual(VEHICLES[3].topSpeed * 1.05)

    const headingBefore = v.heading
    v.steer = 1
    for (let i = 0; i < 30; i++) stepVehicle(w, v, 1 / 60)
    expect(Math.abs(v.heading - headingBefore)).toBeGreaterThan(0.02)
  })

  test('explodes when destroyed and chains to neighbours', () => {
    const w = freshWorld()
    const a = placeCarOnRoad(w, 1)
    const b = placeCar(w, 1, a.x + 4, a.z)
    b.health = 500
    damageVehicle(w, a, 99999)
    expect(a.exploded).toBe(true)
    expect(b.health).toBeLessThan(500)
  })
})

describe('player', () => {
  test('drives a vehicle and covers ground', () => {
    const w = freshWorld()
    resetInput()
    // The player now spawns on the pavement, so put the car on open tarmac.
    const car = placeCarOnRoad(w, 3)
    enterVehicle(w, car.id)
    expect(w.player.inVehicle).toBe(car.id)

    const x0 = w.player.x
    const z0 = w.player.z
    input.forward = 1
    run(6)
    resetInput()
    const travelled = Math.hypot(w.player.x - x0, w.player.z - z0)
    expect(travelled).toBeGreaterThan(8)
    expect(w.stats.distance).toBeGreaterThan(8)
  })

  test('walks on foot without falling through the world', () => {
    const w = freshWorld()
    resetInput()
    w.player.inVehicle = -1
    input.forward = 1
    run(4)
    resetInput()
    // Walking into the sea sinks the player to the drowning floor; nothing
    // should ever take them below it, or launch them into the air.
    expect(w.player.y).toBeGreaterThanOrEqual(WATER_Y - 0.5)
    expect(w.player.y).toBeLessThan(2.5)
    expect(Number.isFinite(w.player.x)).toBe(true)
    expect(Number.isFinite(w.player.z)).toBe(true)
  })

  test('never ends up inside a building', () => {
    const w = freshWorld()
    resetInput()
    w.player.inVehicle = -1
    for (let dir = 0; dir < 4; dir++) {
      w.cam.yaw = dir * (Math.PI / 2)
      input.forward = 1
      run(3)
    }
    resetInput()
    const near = boxesNear(w.city, w.player.x, w.player.z)
    for (let i = 0; i < near.length; i++) {
      const b = w.city.boxes[near[i]]
      const inside =
        Math.abs(w.player.x - b.x) < b.hw - 0.05 && Math.abs(w.player.z - b.z) < b.hd - 0.05
      expect(inside).toBe(false)
    }
  })
})

describe('combat', () => {
  test('explosions damage people, cars and the player', () => {
    const w = freshWorld()
    const ped = spawnPed(w, w.player.x + 4, w.player.z)!
    const car = placeCar(w, 1, w.player.x + 5, w.player.z)
    const health0 = w.player.health

    explode(w, w.player.x + 3, 1, w.player.z, 200, 12, true)

    expect(ped.health).toBeLessThan(100)
    expect(car.health).toBeLessThan(VEHICLES[1].health)
    expect(w.player.health).toBeLessThan(health0)
  })

  test('every weapon is internally consistent', () => {
    for (const wp of WEAPONS) {
      expect(wp.damage).toBeGreaterThan(0)
      expect(wp.rpm).toBeGreaterThan(0)
      expect(wp.pellets).toBeGreaterThanOrEqual(1)
      expect(wp.range).toBeGreaterThan(0)
      if (wp.projectile) expect(wp.splash).toBeGreaterThan(0)
    }
  })
})

describe('wanted system', () => {
  test('escalates after crimes and sends police', () => {
    const w = freshWorld()
    for (let i = 0; i < 6; i++) {
      const ped = spawnPed(w, w.player.x + 5 + i, w.player.z + 3)
      if (ped) damagePed(w, ped, 500, true)
    }
    expect(w.wantedHeat).toBeGreaterThan(300)
    run(8)
    expect(w.wanted).toBeGreaterThanOrEqual(1)
    const pursuit = w.vehicles.filter((v) => v.alive && v.chasing)
    expect(pursuit.length).toBeGreaterThan(0)
  })

  test('cools down once the player breaks contact', () => {
    const w = freshWorld()
    w.wantedHeat = 400
    run(2)
    const peak = w.wanted
    expect(peak).toBeGreaterThanOrEqual(1)
    // Stay out of contact the way outrunning a pursuit would: no unit ever
    // gets close enough to re-establish it.
    for (let second = 0; second < 40; second++) {
      for (const v of w.vehicles) if (v.chasing) v.alive = false
      for (const p of w.peds) if (p.isCop) p.alive = false
      run(1)
    }
    expect(w.wantedHeat).toBeLessThan(400)
    expect(w.wanted).toBeLessThan(peak)
  })
})

describe('missions', () => {
  test('mission table is well formed and fully reachable', () => {
    const ids = new Set(MISSIONS.map((m) => m.id))
    expect(ids.size).toBe(MISSIONS.length)
    for (const m of MISSIONS) {
      expect(m.stages.length).toBeGreaterThan(0)
      expect(m.payout).toBeGreaterThan(0)
      if (m.requires) expect(ids.has(m.requires)).toBe(true)
    }
    // Walking the requirement chain must unlock everything.
    const done = new Set<string>()
    for (let pass = 0; pass < MISSIONS.length + 1; pass++) {
      for (const m of MISSIONS) if (!m.requires || done.has(m.requires)) done.add(m.id)
    }
    expect(done.size).toBe(MISSIONS.length)
  })

  test('starting a mission publishes an objective', () => {
    const w = freshWorld()
    let objective = ''
    const cb = noopCallbacks()
    cb.objective = (label) => {
      objective = label
    }
    const started = startMission(w, 'm1', cb)
    expect(started).toBe(true)
    expect(objective.length).toBeGreaterThan(0)

    // Stealing any car satisfies the first stage of m1.
    const car = placeCar(w, 1, w.player.x + 2, w.player.z)
    enterVehicle(w, car.id)
    run(1, cb)
    expect(w.markers.some((m) => m.kind === 'objective')).toBe(true)
  })

  test('world markers are rebuilt from save progress', () => {
    const w = freshWorld()
    refreshWorldMarkers(w, [])
    const first = w.markers.filter((m) => m.kind === 'mission').length
    expect(first).toBeGreaterThan(0)
    expect(w.markers.some((m) => m.kind === 'shop')).toBe(true)
    expect(w.markers.some((m) => m.kind === 'activity')).toBe(true)

    refreshWorldMarkers(w, ['m1'])
    const after = w.markers.filter((m) => m.kind === 'mission')
    expect(after.some((m) => m.id === 'm1')).toBe(false)
    expect(after.some((m) => m.id === 'm2')).toBe(true)
  })
})

describe('collectibles and shops', () => {
  test('seeds the full set exactly once', () => {
    const w = freshWorld()
    seedCollectibles(w, [])
    seedPickups(w)
    seedWeapons(w)
    const sigils = w.pickups.filter((p) => p.kind === 'sigil')
    expect(sigils.length).toBe(60)

    seedCollectibles(w, [])
    seedPickups(w)
    seedWeapons(w)
    expect(w.pickups.filter((p) => p.kind === 'sigil').length).toBe(60)

    const weapons = w.pickups.filter((p) => p.kind === 'weapon')
    expect(weapons.length).toBeGreaterThan(10)
    for (const p of weapons) expect(WEAPONS[p.value]).toBeDefined()
  })

  test('respects already-collected sigils', () => {
    const w = freshWorld()
    seedCollectibles(w, [0, 1, 2, 3, 4])
    expect(w.pickups.filter((p) => p.kind === 'sigil').length).toBe(55)
  })
})

describe('simulation stability', () => {
  test('runs a long session without NaN or runaway entity counts', () => {
    const w = freshWorld()
    resetInput()
    input.forward = 1
    run(45)
    resetInput()

    expect(Number.isFinite(w.player.x)).toBe(true)
    expect(Number.isFinite(w.player.z)).toBe(true)
    expect(Number.isFinite(w.player.health)).toBe(true)
    for (const v of w.vehicles) {
      if (!v.alive) continue
      expect(Number.isFinite(v.x)).toBe(true)
      expect(Number.isFinite(v.speed)).toBe(true)
      expect(Math.abs(v.x)).toBeLessThan(WORLD)
    }
    expect(w.vehicles.filter((v) => v.alive).length).toBeLessThanOrEqual(w.vehicles.length)
    expect(w.peds.filter((p) => p.alive).length).toBeLessThanOrEqual(w.peds.length)
    expect(getWorld()).toBe(w)
  })

  test('the in-game clock advances and wraps', () => {
    const w = freshWorld()
    const t0 = w.clock
    run(30)
    expect(w.clock).not.toBe(t0)
    expect(w.clock).toBeGreaterThanOrEqual(0)
    expect(w.clock).toBeLessThan(24)
  })
})


/* ------------------------------------------------------------- air and sea */

describe('rotorcraft', () => {
  test('sits on the pad, climbs on collective, and flies on pitch', () => {
    const w = freshWorld()
    const pad = w.city.helipads[0]
    const h = placeCar(w, HELI_CIVILIAN, pad.x, pad.z)
    h.occupant = 'player'

    h.collective = 0.5
    for (let i = 0; i < 120; i++) stepVehicleAny(w, h, 1 / 60)
    expect(h.y).toBeLessThan(0.2) // neutral collective holds it down

    h.collective = 1
    for (let i = 0; i < 240; i++) stepVehicleAny(w, h, 1 / 60)
    expect(h.y).toBeGreaterThan(12)

    const x0 = h.x
    const z0 = h.z
    h.collective = 0.5
    h.throttle = 1 // nose down
    for (let i = 0; i < 240; i++) stepVehicleAny(w, h, 1 / 60)
    expect(Math.hypot(h.x - x0, h.z - z0)).toBeGreaterThan(15)
    expect(Number.isFinite(h.y)).toBe(true)
  })

  test('flies over buildings it could not drive through', () => {
    const w = freshWorld()
    // Park it right against a building, then climb above the roof line.
    const box = w.city.boxes.find((b) => b.h > 8 && b.h < 20)!
    const h = placeCar(w, HELI_CIVILIAN, box.x, box.z)
    h.occupant = 'player'
    h.y = box.h + 12
    h.collective = 0.5
    const y0 = h.y
    for (let i = 0; i < 120; i++) stepVehicleAny(w, h, 1 / 60)
    // Above the roof there is nothing to push it out of, so it holds station.
    expect(Math.abs(h.y - y0)).toBeLessThan(6)
    expect(Math.hypot(h.x - box.x, h.z - box.z)).toBeLessThan(6)
  })
})

describe('boats', () => {
  test('make way over water and bog down on land', () => {
    const w = freshWorld()
    const mooring = w.city.moorings[0]
    expect(overWater(w.city, mooring.x, mooring.z)).toBe(true)

    const b = placeCar(w, BOAT_FAST, mooring.x, mooring.z)
    b.heading = mooring.heading
    b.occupant = 'player'
    b.throttle = 1
    const x0 = b.x
    const z0 = b.z
    for (let i = 0; i < 300; i++) stepVehicleAny(w, b, 1 / 60)
    expect(Math.hypot(b.x - x0, b.z - z0)).toBeGreaterThan(12)
    // Riding the surface, not the seabed or the sky.
    expect(b.y).toBeGreaterThan(WATER_Y - 1.5)
    expect(b.y).toBeLessThan(WATER_Y + 1.5)

    const road = randomRoadPoint(w.city, { x: 0, z: 0 }, 0, 1e9)
    const beached = placeCar(w, BOAT_FAST, road.x, road.z)
    beached.occupant = 'player'
    beached.throttle = 1
    for (let i = 0; i < 300; i++) stepVehicleAny(w, beached, 1 / 60)
    expect(Math.abs(beached.speed)).toBeLessThan(1)
  })

  test('the sea the boat rides matches the sea the shader draws', () => {
    // Both read from waveHeight(); this guards them drifting apart.
    for (let i = 0; i < 20; i++) {
      const x = (Math.random() - 0.5) * 800
      const z = (Math.random() - 0.5) * 800
      const t = Math.random() * 40
      const a = seaLevelAt(x, z, t, 0.3)
      const b = WATER_Y + waveHeight(x, z, t, 0.3)
      expect(a).toBeCloseTo(b, 6)
    }
  })

  test('every vehicle declares a coherent domain', () => {
    for (const v of VEHICLES) {
      const domain = domainOf(v)
      expect(['road', 'air', 'water']).toContain(domain)
      if (domain === 'air') expect(v.cls).toBe('heli')
      if (domain === 'water') expect(v.cls).toBe('boat')
      if (domain === 'road') expect(v.wheelR).toBeGreaterThan(0.25)
    }
  })
})

/* ---------------------------------------------------------------- factions */

describe('factions', () => {
  test('civilians are never a party to a fight', () => {
    expect(factionsHostile(Faction.Civilian, Faction.GangRed)).toBe(false)
    expect(factionsHostile(Faction.GangRed, Faction.Civilian)).toBe(false)
    expect(factionsHostile(Faction.GangRed, Faction.GangRed)).toBe(false)
    expect(factionsHostile(Faction.GangRed, Faction.GangBlue)).toBe(true)
    expect(factionsHostile(Faction.Police, Faction.GangBlue)).toBe(true)
  })

  test('rival crews shoot each other without involving the player', () => {
    const w = freshWorld()

    // Line them up along an open street so neither crew is behind a wall, and
    // stand the player well back on the pavement.
    const node = w.city.nodes.find((n) => n.links.length > 0)!
    const along = w.city.nodes[node.links[0]]
    const span = Math.hypot(along.x - node.x, along.z - node.z) || 1
    const dx = (along.x - node.x) / span
    const dz = (along.z - node.z) / span
    const stand = sidewalkNear(w.city, node.x - dx * 70, node.z - dz * 70)
    w.player.x = stand.x
    w.player.z = stand.z
    w.player.invuln = 999 // this test is about the crews, not the player's luck

    const crew = []
    for (let i = 0; i < 4; i++) {
      const a = spawnPed(w, node.x + dx * (2 + i * 2), node.z + dz * (2 + i * 2), { faction: Faction.GangRed })
      const b = spawnPed(w, node.x + dx * (20 + i * 2), node.z + dz * (20 + i * 2), { faction: Faction.GangBlue })
      if (a) crew.push(a)
      if (b) crew.push(b)
    }
    expect(crew.length).toBe(8)

    run(20)

    // Count only the peds this test placed, not ambient crews that wandered in.
    const down = crew.filter((p) => !p.alive || p.state === 'dead').length
    expect(down).toBeGreaterThan(0)
    expect(w.wanted).toBe(0) // a turf war is not the player's crime
    // And nobody switched targets to an uninvolved bystander.
    expect(crew.some((p) => p.foe === FOE_PLAYER)).toBe(false)
  })

  test('shooting a crew member turns that crew on the player', () => {
    const w = freshWorld()
    const member = spawnPed(w, w.player.x + 8, w.player.z + 4, { faction: Faction.GangRed })!
    expect(w.gangAnger[Faction.GangRed]).toBe(0)
    damagePed(w, member, 20, true)
    expect(w.gangAnger[Faction.GangRed]).toBeGreaterThan(0)
    expect(w.gangAnger[Faction.GangBlue]).toBe(0) // and only that crew
  })
})

/* --------------------------------------------------------------- dispatch */

describe('emergency response', () => {
  test('a body opens a medical incident and gets a unit assigned', () => {
    const w = freshWorld()
    resetIncidents()
    const victim = spawnPed(w, w.player.x + 12, w.player.z + 6)!
    damagePed(w, victim, 500, false)

    run(4)
    const medical = activeIncidents().filter((i) => i.kind === 'medical')
    expect(medical.length).toBeGreaterThan(0)
    expect(medical[0].vehicle).toBeGreaterThanOrEqual(0)
    const unit = w.vehicles[medical[0].vehicle]
    expect(unit.alive).toBe(true)
    expect(unit.hasGoal).toBe(true)
    expect(unit.sirenOn).toBe(true)
  })

  test('a unit that reaches the scene puts responders on the ground', () => {
    const w = freshWorld()
    resetIncidents()
    const victim = spawnPed(w, w.player.x + 12, w.player.z + 6)!
    damagePed(w, victim, 500, false)
    run(4)

    const inc = activeIncidents().find((i) => i.kind === 'medical')!
    expect(inc.vehicle).toBeGreaterThanOrEqual(0)
    const unit = w.vehicles[inc.vehicle]
    // Skip the cross-town drive; this is about what happens on arrival.
    unit.x = inc.rx
    unit.z = inc.rz
    unit.vx = 0
    unit.vz = 0
    const pedsBefore = w.peds.filter((p) => p.alive).length

    run(3)
    expect(inc.arrived).toBe(true)
    expect(inc.respondersOut).toBe(true)
    expect(w.peds.filter((p) => p.alive).length).toBeGreaterThan(pedsBefore)
  })

  test('a fire crew on scene puts the fire out', () => {
    const w = freshWorld()
    resetIncidents()
    // Put it on the carriageway the player is standing beside.
    const road = w.city.nodes[nearestNode(w.city, w.player.x, w.player.z)]
    const car = placeCar(w, 1, road.x, road.z)
    car.burning = 60 // far longer than the test, so only the crew can end it
    car.health = VEHICLES[1].health * 0.9

    run(4)
    const inc = activeIncidents().find((i) => i.kind === 'fire')
    expect(inc).toBeDefined()
    expect(inc!.vehicle).toBeGreaterThanOrEqual(0)
    const unit = w.vehicles[inc!.vehicle]
    unit.x = inc!.rx
    unit.z = inc!.rz
    unit.vx = 0
    unit.vz = 0

    const burn0 = car.burning
    run(6)
    expect(inc!.arrived).toBe(true)
    expect(car.burning).toBeLessThan(burn0 - 2)
  })

  test('incidents are bounded and release their units afterwards', () => {
    const w = freshWorld()
    resetIncidents()
    for (let i = 0; i < 12; i++) {
      const victim = spawnPed(w, w.player.x + 10 + i * 3, w.player.z + 6)
      if (victim) damagePed(w, victim, 500, false)
    }
    run(20)
    expect(activeIncidents().length).toBeLessThanOrEqual(4)

    // Closing an incident releases its unit back into traffic rather than
    // leaking it. Checked immediately: left running, the same slot can quite
    // legitimately be dispatched again to one of the other bodies.
    const dispatched = activeIncidents().map((i) => i.vehicle).filter((id) => id >= 0)
    expect(dispatched.length).toBeGreaterThan(0)
    resetIncidents(w)
    for (const id of dispatched) {
      const v = w.vehicles[id]
      expect(v.hasGoal).toBe(false)
      expect(v.role).not.toBe('mission')
      expect(v.sirenOn).toBe(false)
    }
  })
})


/* ------------------------------------------------------------ storm, rubber */

describe('lightning', () => {
  test('a strike flashes in pulses and then stops', () => {
    expect(flashProfile(-1, 1)).toBe(0)
    expect(flashProfile(0, 1)).toBeCloseTo(1, 2)
    expect(flashProfile(0.6, 1)).toBe(0)

    // A dip between the main strike and the first re-strike is what makes it
    // read as lightning rather than a fade.
    const dip = flashProfile(0.08, 1)
    const restrike = flashProfile(0.11, 1)
    expect(restrike).toBeGreaterThan(dip)
    expect(flashProfile(0.24, 1)).toBeGreaterThan(flashProfile(0.3, 1))
    expect(flashProfile(0.1, 0.5)).toBeCloseTo(flashProfile(0.1, 1) * 0.5, 5)
  })

  test('storms produce strikes and clear skies do not', () => {
    const stormy = freshWorld()
    stormy.weather = 1
    stormy.weatherTarget = 1
    let struck = false
    for (let i = 0; i < 60 && !struck; i++) {
      run(1)
      if (stormy.lightning.t >= 0) struck = true
    }
    expect(struck).toBe(true)
    // Thunder is delayed by the distance it has to travel.
    const bolt = stormy.lightning
    const distance = Math.hypot(bolt.x - stormy.player.x, bolt.z - stormy.player.z)
    expect(bolt.thunderAt === -1 || Math.abs(bolt.thunderAt - distance / 340) < 0.001).toBe(true)

    const clear = freshWorld()
    clear.weather = 0.05
    clear.weatherTarget = 0.05
    run(30)
    expect(clear.lightning.t).toBeLessThan(0)
  })
})

describe('tyre marks', () => {
  test('a drifting car lays rubber and a cruising one does not', () => {
    const w = freshWorld()
    const v = placeCarOnRoad(w, 3)
    v.occupant = 'player'
    v.throttle = 1
    for (let i = 0; i < 180; i++) stepVehicleAny(w, v, 1 / 60)

    const cruising = w.skids.filter((s) => s.alive).length
    expect(cruising).toBe(0)

    // Full lock plus handbrake: that is a slide.
    v.steer = 1
    v.handbrake = true
    for (let i = 0; i < 120; i++) stepVehicleAny(w, v, 1 / 60)
    const drifting = w.skids.filter((s) => s.alive).length
    expect(drifting).toBeGreaterThan(4)

    // Marks come in pairs, one per rear wheel.
    expect(drifting % 2).toBe(0)
  })

  test('marks fade and the pool never overflows', () => {
    const w = freshWorld()
    for (let i = 0; i < 2000; i++) {
      spawnSkid(w, w.player.x + i * 0.2, w.player.z, 0, 0.25, 1)
    }
    expect(w.skids.filter((s) => s.alive).length).toBeLessThanOrEqual(w.skids.length)

    const before = w.skids.filter((s) => s.alive).length
    expect(before).toBeGreaterThan(0)
    run(30)
    const after = w.skids.filter((s) => s.alive).length
    expect(after).toBeLessThan(before)
  })
})

describe('roadblocks', () => {
  test('cruisers are parked across a junction ahead at four stars', () => {
    const w = freshWorld()
    const v = placeCarOnRoad(w, 3)
    enterVehicle(w, v.id)
    w.wantedHeat = 2000 // four stars

    // Drive a real route: follow the road graph so the pursuit has a heading to
    // predict, rather than holding forward into the nearest wall.
    let at = nearestNode(w.city, v.x, v.z)
    let from = w.city.nodes[at].links[0]

    let parked: typeof w.vehicles = []
    for (let second = 0; second < 45 && parked.length < 2; second++) {
      const node = w.city.nodes[at]
      const options = node.links.filter((l) => l !== from)
      const next = w.city.nodes[options.length ? options[0] : node.links[0]]
      const dx = next.x - node.x
      const dz = next.z - node.z
      const len = Math.hypot(dx, dz) || 1

      v.x = node.x
      v.z = node.z
      v.heading = Math.atan2(dx / len, dz / len)
      v.vx = (dx / len) * 22
      v.vz = (dz / len) * 22
      v.speed = 22

      run(1)
      from = at
      at = node.links.includes(from) && options.length ? options[0] : node.links[0]

      parked = w.vehicles.filter(
        (c) => c.alive && c.role === 'police' && c.occupant === 'none' && c.aiSpeedLimit === 0,
      )
    }

    expect(parked.length).toBeGreaterThanOrEqual(2)

    // They form a line across the road, not a heap.
    const spread = Math.max(...parked.map((a) =>
      Math.max(...parked.map((b) => Math.hypot(a.x - b.x, a.z - b.z))),
    ))
    expect(spread).toBeGreaterThan(2.5)
    for (const c of parked) {
      expect(Math.hypot(c.x - w.player.x, c.z - w.player.z)).toBeLessThan(400)
    }
  })
})

describe('photo mode', () => {
  test('the free camera flies without moving the player', () => {
    const w = freshWorld()
    resetInput()
    const px = w.player.x
    const pz = w.player.z
    w.freeCam = true
    w.cam.yaw = 0
    w.cam.pitch = 0
    const cx = w.cam.x
    const cz = w.cam.z

    input.forward = 1
    run(2)
    input.forward = 0

    expect(Math.hypot(w.cam.x - cx, w.cam.z - cz)).toBeGreaterThan(5)
    expect(w.player.x).toBeCloseTo(px, 3)
    expect(w.player.z).toBeCloseTo(pz, 3)

    // It flies along the camera's forward vector, and stays above the ground.
    const dx = w.cam.x - cx
    const dz = w.cam.z - cz
    const len = Math.hypot(dx, dz)
    expect((dx * forwardX(0) + dz * forwardZ(0)) / len).toBeGreaterThan(0.9)
    expect(w.cam.y).toBeGreaterThanOrEqual(0.4)

    w.freeCam = false
    resetInput()
  })
})
