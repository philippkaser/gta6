import { ACTIVITIES, MISSIONS, VEHICLES, type MissionDef, type StageDef } from '../defs'
import { randomRoadPoint } from '../world/city'
import { spawnPed } from './peds'
import { resetVehicle } from './traffic'
import { clearHeat } from './police'
import { freeVehicle, type Marker, type Ped, type World } from '../world/runtime'
import { sfx } from '../audio'

export interface MissionCallbacks {
  objective: (label: string, sub: string, timer: number) => void
  notify: (title: string, body: string, kind: 'info' | 'good' | 'bad' | 'money' | 'mission') => void
  say: (speaker: string, line: string) => void
  money: (amount: number) => void
  completed: (id: string) => void
  missionState: (name: string, active: boolean) => void
}

interface Runtime {
  def: MissionDef | null
  activity: string | null
  stage: number
  timer: number
  elapsed: number
  targetX: number
  targetZ: number
  targetRadius: number
  enemies: Ped[]
  checkpoints: { x: number; z: number }[]
  checkpointIdx: number
  chaseVehicle: number
  needCount: number
  haveCount: number
  killBaseline: number
  score: number
  wave: number
  waveTimer: number
}

const rt: Runtime = {
  def: null, activity: null, stage: 0, timer: 0, elapsed: 0, targetX: 0, targetZ: 0,
  targetRadius: 8, enemies: [], checkpoints: [], checkpointIdx: 0, chaseVehicle: -1,
  needCount: 0, haveCount: 0, killBaseline: 0, score: 0, wave: 0, waveTimer: 0,
}

export const missionActive = () => rt.def !== null || rt.activity !== null
export const missionName = () => rt.def?.name ?? (ACTIVITIES.find((a) => a.id === rt.activity)?.name ?? '')

const CHATTER: Record<string, string[]> = {
  start: [
    "Lena: You're on. Don't make me regret the phone call.",
    'Lena: Clock is running. Try to keep the car in one piece.',
    "Ray: Radio's on, eyes open. Go.",
  ],
  progress: [
    'Lena: Good. Keep moving.',
    'Ray: That one worked. Next.',
    "Lena: Don't slow down now.",
  ],
  fail: [
    "Lena: That's it? Call me when you're serious.",
    'Ray: Blown. Walk it off and try again.',
  ],
  done: [
    "Lena: Clean. Money's in your account.",
    'Ray: Told them you were worth it. Do not prove me wrong.',
  ],
}

const pick = <T,>(a: T[]) => a[(Math.random() * a.length) | 0]

function clearStageEntities(w: World) {
  for (const e of rt.enemies) {
    if (e.alive && e.mission && e.state !== 'dead') e.alive = false
  }
  rt.enemies = []
  if (rt.chaseVehicle >= 0) {
    const v = w.vehicles[rt.chaseVehicle]
    if (v && v.role === 'mission' && v.occupant !== 'player') v.alive = false
    rt.chaseVehicle = -1
  }
  w.markers = w.markers.filter((m) => m.kind !== 'objective' && m.kind !== 'checkpoint')
  w.pickups = w.pickups.filter((p) => p.kind !== 'mission')
}

function setObjectiveMarker(w: World, x: number, z: number, r: number, label: string) {
  rt.targetX = x
  rt.targetZ = z
  rt.targetRadius = r
  w.markers = w.markers.filter((m) => m.kind !== 'objective')
  w.markers.push({ x, z, r, kind: 'objective', label, id: 'obj' })
}

function spawnEnemies(w: World, n: number, x: number, z: number, radius: number) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random()
    const r = radius * (0.35 + Math.random() * 0.65)
    const ped = spawnPed(w, x + Math.cos(a) * r, z + Math.sin(a) * r, { hostile: true, mission: true })
    if (ped) rt.enemies.push(ped)
  }
}

function beginStage(w: World, cb: MissionCallbacks) {
  const def = rt.def
  if (!def) return
  const stage = def.stages[rt.stage]
  startStageCommon(w, cb, stage)
}

function startStageCommon(w: World, cb: MissionCallbacks, stage: StageDef) {
  const p = w.player
  clearStageEntities(w)
  rt.timer = stage.time ?? 0
  rt.elapsed = 0
  rt.haveCount = 0
  rt.checkpointIdx = 0
  rt.checkpoints = []
  rt.wave = 0
  rt.waveTimer = 0

  switch (stage.kind) {
    case 'goto': {
      const pt = randomRoadPoint(w.city, p, 180, 620)
      setObjectiveMarker(w, pt.x, pt.z, stage.n ?? 9, stage.label)
      break
    }
    case 'steal': {
      cb.notify('Objective', stage.label, 'mission')
      break
    }
    case 'kill': {
      const pt = randomRoadPoint(w.city, p, 24, 70)
      rt.needCount = stage.enemies ?? stage.n ?? 4
      spawnEnemies(w, rt.needCount, pt.x, pt.z, 16)
      setObjectiveMarker(w, pt.x, pt.z, 26, stage.label)
      break
    }
    case 'collect': {
      rt.needCount = stage.n ?? 3
      const base = randomRoadPoint(w.city, p, 20, 90)
      for (let i = 0; i < rt.needCount; i++) {
        const a = (i / rt.needCount) * Math.PI * 2
        const r = 12 + Math.random() * 16
        w.pickups.push({
          alive: true, x: base.x + Math.cos(a) * r, y: 1, z: base.z + Math.sin(a) * r,
          kind: 'mission', value: 0, tag: 'stage', spin: Math.random() * 6.28,
        })
      }
      setObjectiveMarker(w, base.x, base.z, 30, stage.label)
      break
    }
    case 'race': {
      const count = stage.laps ?? 6
      let cx = p.x
      let cz = p.z
      for (let i = 0; i < count; i++) {
        const pt = randomRoadPoint(w.city, { x: cx, z: cz }, 120, 320)
        rt.checkpoints.push(pt)
        cx = pt.x
        cz = pt.z
      }
      const first = rt.checkpoints[0]
      setObjectiveMarker(w, first.x, first.z, 11, 'Checkpoint 1')
      break
    }
    case 'chase': {
      const slot = freeVehicle(w)
      if (slot) {
        const pt = randomRoadPoint(w.city, p, 40, 120)
        resetVehicle(slot, 4)
        slot.role = 'mission'
        slot.occupant = 'ai'
        slot.x = pt.x
        slot.z = pt.z
        slot.from = 0
        slot.to = 0
        slot.fleeing = true
        slot.aiSpeedLimit = 26
        slot.color = [0.9, 0.1, 0.35]
        slot.missionTag = 'chase'
        const near = w.city.nodes
        let bestI = 0
        let bestD = Infinity
        for (let i = 0; i < near.length; i++) {
          if (!near[i].links.length) continue
          const d = (near[i].x - pt.x) ** 2 + (near[i].z - pt.z) ** 2
          if (d < bestD) {
            bestD = d
            bestI = i
          }
        }
        slot.from = bestI
        slot.to = near[bestI].links[0]
        rt.chaseVehicle = slot.id
      }
      break
    }
    case 'survive': {
      rt.needCount = stage.enemies ?? 10
      setObjectiveMarker(w, p.x, p.z, 40, stage.label)
      break
    }
    case 'escape': {
      w.wantedHeat = Math.max(w.wantedHeat, 900)
      break
    }
  }
  cb.objective(stage.label, rt.def?.name ?? missionName(), rt.timer)
}

export function startMission(w: World, id: string, cb: MissionCallbacks): boolean {
  if (missionActive()) return false
  const def = MISSIONS.find((m) => m.id === id)
  if (!def) return false
  rt.def = def
  rt.activity = null
  rt.stage = 0
  rt.score = 0
  clearStageEntities(w)
  cb.missionState(def.name, true)
  cb.notify('Mission started', def.name, 'mission')
  cb.say('Lena', pick(CHATTER.start).replace(/^\w+: /, ''))
  beginStage(w, cb)
  sfx.alarm()
  return true
}

export function startActivity(w: World, id: string, cb: MissionCallbacks): boolean {
  if (missionActive()) return false
  const act = ACTIVITIES.find((a) => a.id === id)
  if (!act) return false
  rt.activity = id
  rt.def = null
  rt.stage = 0
  rt.score = 0
  rt.killBaseline = w.stats.kills
  cb.missionState(act.name, true)
  cb.notify(act.name, act.desc, 'mission')

  const p = w.player
  switch (act.kind) {
    case 'race':
      startStageCommon(w, cb, { kind: 'race', label: 'Street Race', laps: 8, time: 230 })
      break
    case 'rampage':
      rt.timer = 120
      rt.needCount = 24
      cb.objective('Take out 24 targets', act.name, rt.timer)
      break
    case 'delivery':
      startStageCommon(w, cb, { kind: 'goto', label: 'Drop 1', n: 9, time: 80, vehicleRequired: true })
      rt.needCount = 5
      break
    case 'vigilante':
      rt.timer = 150
      rt.needCount = 6
      spawnEnemies(w, 4, p.x + 60, p.z + 40, 24)
      cb.objective('Neutralise the suspects', act.name, rt.timer)
      break
    case 'taxi':
      startStageCommon(w, cb, { kind: 'goto', label: 'Pick up the fare', n: 9, time: 90, vehicleRequired: true })
      rt.needCount = 6
      break
    case 'stunt':
      rt.timer = 150
      rt.needCount = 5
      cb.objective('Land 5 big jumps', act.name, rt.timer)
      break
    case 'survival':
      rt.timer = 0
      rt.wave = 0
      rt.waveTimer = 1
      cb.objective('Survive the waves', act.name, 0)
      break
  }
  sfx.alarm()
  return true
}

export function failMission(w: World, cb: MissionCallbacks, reason: string) {
  if (!missionActive()) return
  cb.notify('Mission failed', reason, 'bad')
  cb.say('Lena', pick(CHATTER.fail).replace(/^\w+: /, ''))
  endMission(w, cb)
}

function endMission(w: World, cb: MissionCallbacks) {
  clearStageEntities(w)
  rt.def = null
  rt.activity = null
  cb.objective('', '', 0)
  cb.missionState('', false)
}

function completeMission(w: World, cb: MissionCallbacks) {
  const def = rt.def
  const act = ACTIVITIES.find((a) => a.id === rt.activity)
  const payout = def?.payout ?? act?.reward ?? 0
  const bonus = Math.round(rt.score)
  cb.money(payout + bonus)
  w.stats.moneyEarned += payout + bonus
  if (def) {
    w.stats.missionsDone++
    cb.completed(def.id)
    cb.notify('Mission complete', `${def.name} — $${(payout + bonus).toLocaleString()}`, 'money')
    cb.say('Lena', pick(CHATTER.done).replace(/^\w+: /, ''))
  } else if (act) {
    cb.notify('Challenge complete', `${act.name} — $${(payout + bonus).toLocaleString()}`, 'money')
  }
  sfx.cash()
  endMission(w, cb)
}

function advanceStage(w: World, cb: MissionCallbacks) {
  const def = rt.def
  if (!def) return
  rt.stage++
  if (rt.stage >= def.stages.length) {
    completeMission(w, cb)
    return
  }
  cb.notify('Objective complete', def.stages[rt.stage].label, 'good')
  cb.say('Ray', pick(CHATTER.progress).replace(/^\w+: /, ''))
  beginStage(w, cb)
}

function stageComplete(w: World, cb: MissionCallbacks) {
  if (rt.def) advanceStage(w, cb)
  else completeMission(w, cb)
}

export function updateMissions(w: World, dt: number, cb: MissionCallbacks) {
  if (!missionActive()) return
  const p = w.player
  rt.elapsed += dt

  if (rt.timer > 0) {
    rt.timer -= dt
    if (rt.timer <= 0) {
      rt.timer = 0
      const act = ACTIVITIES.find((a) => a.id === rt.activity)
      if (act && (act.kind === 'rampage' || act.kind === 'stunt' || act.kind === 'vigilante')) {
        if (rt.haveCount >= rt.needCount) completeMission(w, cb)
        else failMission(w, cb, 'Out of time')
      } else {
        failMission(w, cb, 'Out of time')
      }
      return
    }
  }

  if (p.dead > 0) {
    failMission(w, cb, 'You died')
    return
  }

  const stage: StageDef | null = rt.def ? rt.def.stages[rt.stage] : null
  const act = ACTIVITIES.find((a) => a.id === rt.activity)

  // ---- activity-specific scoring
  if (act) {
    switch (act.kind) {
      case 'rampage':
        rt.haveCount = w.stats.kills - rt.killBaseline
        cb.objective(`Targets ${rt.haveCount}/${rt.needCount}`, act.name, rt.timer)
        if (rt.haveCount >= rt.needCount) {
          rt.score = rt.timer * 25
          completeMission(w, cb)
          return
        }
        break
      case 'vigilante': {
        rt.haveCount = w.stats.kills - rt.killBaseline
        cb.objective(`Suspects down ${rt.haveCount}/${rt.needCount}`, act.name, rt.timer)
        const aliveEnemies = rt.enemies.filter((e) => e.alive && e.state !== 'dead').length
        if (aliveEnemies === 0 && rt.haveCount < rt.needCount) {
          spawnEnemies(w, 3, p.x + (Math.random() - 0.5) * 90, p.z + (Math.random() - 0.5) * 90, 20)
        }
        if (rt.haveCount >= rt.needCount) {
          rt.score = rt.timer * 20
          completeMission(w, cb)
          return
        }
        break
      }
      case 'stunt':
        if (w.stats.bestAir > 1.6 && p.inVehicle >= 0 && w.vehicles[p.inVehicle].y < 0.05) {
          rt.haveCount++
          w.stats.bestAir = 0
          w.stats.stuntsLanded++
          cb.notify('Stunt landed', `${rt.haveCount}/${rt.needCount}`, 'good')
        }
        cb.objective(`Jumps ${rt.haveCount}/${rt.needCount}`, act.name, rt.timer)
        if (rt.haveCount >= rt.needCount) {
          completeMission(w, cb)
          return
        }
        break
      case 'survival': {
        const aliveEnemies = rt.enemies.filter((e) => e.alive && e.state !== 'dead').length
        rt.waveTimer -= dt
        if (aliveEnemies === 0 && rt.waveTimer <= 0) {
          rt.wave++
          if (rt.wave > 8) {
            rt.score = rt.wave * 900
            completeMission(w, cb)
            return
          }
          rt.enemies = []
          spawnEnemies(w, 2 + rt.wave * 2, p.x, p.z, 40)
          rt.waveTimer = 4
          cb.notify(`Wave ${rt.wave}`, `${2 + rt.wave * 2} incoming`, 'bad')
        }
        cb.objective(`Wave ${Math.max(1, rt.wave)} — ${aliveEnemies} left`, act.name, 0)
        break
      }
      default:
        break
    }
  }

  // ---- stage / checkpoint logic shared by missions and activities
  const kind = stage?.kind ?? (act?.kind === 'race' ? 'race' : act?.kind === 'delivery' || act?.kind === 'taxi' ? 'goto' : null)
  if (!kind) return

  switch (kind) {
    case 'goto': {
      const d = Math.hypot(p.x - rt.targetX, p.z - rt.targetZ)
      const needCar = stage?.vehicleRequired ?? true
      const ok = d < rt.targetRadius && (!needCar || p.inVehicle >= 0)
      cb.objective(stage?.label ?? 'Drop off', `${Math.round(d)} m`, rt.timer)
      if (ok) {
        if (act && (act.kind === 'delivery' || act.kind === 'taxi')) {
          rt.haveCount++
          rt.score += Math.round(rt.timer * 10)
          if (rt.haveCount >= rt.needCount) {
            completeMission(w, cb)
            return
          }
          cb.notify(act.kind === 'taxi' ? 'Fare delivered' : 'Package delivered', `${rt.haveCount}/${rt.needCount}`, 'good')
          startStageCommon(w, cb, {
            kind: 'goto', label: act.kind === 'taxi' ? `Fare ${rt.haveCount + 1}` : `Drop ${rt.haveCount + 1}`,
            n: 9, time: 75, vehicleRequired: true,
          })
        } else stageComplete(w, cb)
      }
      break
    }
    case 'steal': {
      cb.objective(stage?.label ?? 'Steal a vehicle', p.inVehicle >= 0 ? 'Got one' : 'Find a car', rt.timer)
      if (p.inVehicle >= 0) stageComplete(w, cb)
      break
    }
    case 'kill': {
      const left = rt.enemies.filter((e) => e.alive && e.state !== 'dead').length
      cb.objective(stage?.label ?? 'Eliminate targets', `${rt.needCount - left}/${rt.needCount}`, rt.timer)
      if (left === 0) stageComplete(w, cb)
      break
    }
    case 'collect': {
      const left = w.pickups.filter((x) => x.alive && x.kind === 'mission').length
      cb.objective(stage?.label ?? 'Collect', `${rt.needCount - left}/${rt.needCount}`, rt.timer)
      if (left === 0) stageComplete(w, cb)
      break
    }
    case 'race': {
      const cpt = rt.checkpoints[rt.checkpointIdx]
      if (!cpt) {
        stageComplete(w, cb)
        break
      }
      const d = Math.hypot(p.x - cpt.x, p.z - cpt.z)
      cb.objective(`Checkpoint ${rt.checkpointIdx + 1}/${rt.checkpoints.length}`, `${Math.round(d)} m`, rt.timer)
      if (d < 12 && p.inVehicle >= 0) {
        rt.checkpointIdx++
        rt.timer += 12
        rt.score += 250
        sfx.pickup(1)
        const next = rt.checkpoints[rt.checkpointIdx]
        if (!next) {
          stageComplete(w, cb)
        } else {
          setObjectiveMarker(w, next.x, next.z, 11, `Checkpoint ${rt.checkpointIdx + 1}`)
        }
      }
      break
    }
    case 'chase': {
      const v = rt.chaseVehicle >= 0 ? w.vehicles[rt.chaseVehicle] : null
      if (!v || !v.alive) {
        stageComplete(w, cb)
        break
      }
      const d = Math.hypot(p.x - v.x, p.z - v.z)
      setObjectiveMarker(w, v.x, v.z, 10, stage?.label ?? 'Stop the runner')
      cb.objective(stage?.label ?? 'Stop the runner', `${Math.round(d)} m`, rt.timer)
      if (v.exploded || v.health < VEHICLES[v.def].health * 0.25 || (Math.abs(v.speed) < 1.5 && d < 14)) {
        stageComplete(w, cb)
      }
      break
    }
    case 'survive': {
      rt.waveTimer -= dt
      const aliveEnemies = rt.enemies.filter((e) => e.alive && e.state !== 'dead').length
      if (rt.waveTimer <= 0 && aliveEnemies < 8) {
        spawnEnemies(w, 3, p.x + (Math.random() - 0.5) * 70, p.z + (Math.random() - 0.5) * 70, 18)
        rt.waveTimer = 5.5
      }
      cb.objective(stage?.label ?? 'Hold position', `${Math.ceil(rt.timer)}s`, rt.timer)
      if (rt.timer <= 0.05) stageComplete(w, cb)
      break
    }
    case 'escape': {
      cb.objective(stage?.label ?? 'Lose the police', w.wanted > 0 ? `${w.wanted}★` : 'Clear', rt.timer)
      if (w.wanted === 0) {
        clearHeat(w)
        stageComplete(w, cb)
      }
      break
    }
  }
}

/** Called when the player enters a mission marker in the open world. */
export function markerAt(w: World, x: number, z: number): Marker | null {
  for (const m of w.markers) {
    if (m.kind !== 'mission' && m.kind !== 'activity') continue
    if (Math.hypot(m.x - x, m.z - z) < m.r) return m
  }
  return null
}

/** Rebuild the mission-giver and activity markers for the current save. */
export function refreshWorldMarkers(w: World, completed: string[]) {
  w.markers = w.markers.filter((m) => m.kind === 'objective' || m.kind === 'checkpoint')
  const available = MISSIONS.filter((m) => !completed.includes(m.id) && (!m.requires || completed.includes(m.requires)))
  available.forEach((m, idx) => {
    const seed = m.id.charCodeAt(1) * 977 + idx * 613
    const node = w.city.nodes[seed % w.city.nodes.length]
    if (!node) return
    w.markers.push({ x: node.x, z: node.z, r: 6, kind: 'mission', label: m.name, id: m.id })
  })
  for (let k = 0; k < 7; k++) {
    const node = w.city.nodes[(1721 + k * 2887) % w.city.nodes.length]
    if (!node || !node.links.length) continue
    w.markers.push({ x: node.x, z: node.z, r: 5, kind: 'shop', label: 'Ammu-Coast', id: 'gun' })
  }
  ACTIVITIES.forEach((a, idx) => {
    const seed = 4093 + idx * 1471
    const node = w.city.nodes[seed % w.city.nodes.length]
    if (!node) return
    w.markers.push({ x: node.x, z: node.z, r: 6, kind: 'activity', label: a.name, id: a.id })
  })
}

export function missionProgressLabel() {
  if (rt.def) return `${rt.def.name} — ${rt.stage + 1}/${rt.def.stages.length}`
  const act = ACTIVITIES.find((a) => a.id === rt.activity)
  return act ? act.name : ''
}

export function abortMission(w: World, cb: MissionCallbacks) {
  if (!missionActive()) return
  cb.notify('Mission abandoned', '', 'bad')
  endMission(w, cb)
}
