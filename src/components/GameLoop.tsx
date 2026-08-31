import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { MathUtils } from 'three'
import { PLAYER } from '../game/config'
import { VEHICLES, WEAPONS, domainOf } from '../game/defs'
import {
  lightningFlash, onPickupCollected, playerContext, respawnPlayer, stepGame,
  type EngineCallbacks,
} from '../game/engine'
import { getWorld } from '../game/world/runtime'
import { pollInput, setSensitivity } from '../game/input'
import { useGame, saveGame } from '../game/state'
import { updateEnv } from '../three/env'
import { refreshWorldMarkers } from '../game/systems/missions'
import { duckMusic } from '../game/audio'

const SYNC_INTERVAL = 0.09

export function GameLoop() {
  const camera = useThree((s) => s.camera)
  const syncTimer = useRef(0)
  const fpsAccum = useRef({ t: 0, n: 0 })
  const collected = useRef<number[]>([])
  const lastMarkerRefresh = useRef(-1)

  const cb = useMemo<EngineCallbacks>(() => {
    const g = useGame.getState
    return {
      objective: (label, sub, timer) =>
        useGame.setState({ objective: label, objectiveSub: sub, objectiveTimer: timer }),
      notify: (title, body, kind) => g().notify(title, body, kind),
      say: (speaker, line) => g().say(speaker, line),
      money: (amount) => {
        g().addMoney(amount)
        if (amount > 0) duckMusic(0.4, 1.2)
      },
      completed: (id) => g().markCompleted(id),
      missionState: (name, active) => useGame.setState({ missionName: name, missionActive: active }),
      sigil: (total) => useGame.setState({ sigils: total }),
      openShop: (id) => {
        useGame.setState({ screen: 'shop', shopId: id })
        document.exitPointerLock?.()
      },
      onEnterVehicle: (name) => useGame.setState({ inVehicle: true, vehicleName: name }),
      onExitVehicle: () => useGame.setState({ inVehicle: false, vehicleName: '' }),
      onBusted: () => {
        const w = getWorld()
        g().notify('Busted', 'Bail and a lecture. $500 gone.', 'bad')
        g().addMoney(-500)
        respawnPlayer(w, true)
      },
      onDied: () => {
        const w = getWorld()
        g().notify('Wasted', 'Patched up at Solano General. $250 gone.', 'bad')
        g().addMoney(-250)
        setTimeout(() => respawnPlayer(w, false), 1500)
      },
      onPickup: (kind, value, tag) => {
        const w = getWorld()
        onPickupCollected(w, kind, value, tag, cbRef.current, collected.current)
      },
    }
  }, [])
  const cbRef = useRef(cb)
  cbRef.current = cb

  useEffect(() => {
    const s = useGame.getState().settings
    setSensitivity(s.sensitivity, s.invertY)
    const unsub = useGame.subscribe((st) => {
      setSensitivity(st.settings.sensitivity, st.settings.invertY)
    })
    return unsub
  }, [])

  useFrame((_, rawDelta) => {
    const w = getWorld()
    const store = useGame.getState()
    const playing = store.screen === 'playing'
    const dt = Math.min(rawDelta, 0.1)

    pollInput()
    w.paused = !playing

    if (playing) {
      stepGame(dt, cbRef.current, store.completed, collected.current)
    }

    // Environment palette drives every custom shader and both key lights.
    updateEnv(w.clock, w.weather, w.time, w.wind, lightningFlash(w))

    // ---- camera
    const shake = w.cam.shake
    const jitter = shake * 0.16
    camera.position.set(
      w.cam.x + (Math.random() - 0.5) * jitter,
      w.cam.y + (Math.random() - 0.5) * jitter,
      w.cam.z + (Math.random() - 0.5) * jitter,
    )
    camera.rotation.order = 'YXZ'
    camera.rotation.set(
      w.cam.pitch + (Math.random() - 0.5) * shake * 0.012,
      w.cam.yaw + Math.PI + (Math.random() - 0.5) * shake * 0.012,
      (Math.random() - 0.5) * shake * 0.02,
    )
    const persp = camera as typeof camera & { fov: number; updateProjectionMatrix: () => void }
    const targetFov = w.cam.fov * (store.settings.fov / 68)
    if (Math.abs(persp.fov - targetFov) > 0.05) {
      persp.fov = MathUtils.lerp(persp.fov, targetFov, 0.3)
      persp.updateProjectionMatrix()
    }

    // ---- HUD sync, throttled so React never runs at frame rate
    fpsAccum.current.t += rawDelta
    fpsAccum.current.n++
    syncTimer.current -= rawDelta
    if (syncTimer.current <= 0) {
      syncTimer.current = SYNC_INTERVAL
      const p = w.player
      const ctx = playerContext(w)
      const veh = p.inVehicle >= 0 ? w.vehicles[p.inVehicle] : null
      const fps = fpsAccum.current.n / Math.max(0.0001, fpsAccum.current.t)
      fpsAccum.current = { t: 0, n: 0 }

      useGame.setState({
        health: Math.round(p.health),
        armor: Math.round(p.armor),
        wanted: w.wanted,
        district: ctx.district,
        clockLabel: ctx.clockLabel,
        weatherLabel: ctx.weatherLabel,
        inVehicle: !!veh,
        vehicleName: veh ? store.vehicleName : '',
        speedKph: veh ? Math.hypot(veh.vx, veh.vz) * 3.6 : 0,
        altitude: veh ? veh.y : 0,
        flying: !!veh && domainOf(VEHICLES[veh.def]) === 'air',
        gear: veh ? Math.max(1, Math.min(6, Math.floor(Math.abs(veh.speed) / 9) + 1)) : 1,
        vehicleHealth: veh ? Math.max(0, veh.health / 1500) : 1,
        weapon: p.weapon,
        clip: Number.isFinite(p.clip[p.weapon]) ? p.clip[p.weapon] : -1,
        ammo: Number.isFinite(p.ammo[p.weapon]) ? Math.round(p.ammo[p.weapon]) : -1,
        ownedWeapons: [...p.owned],
        fps: Math.round(fps),
      })

      // Keep the world markers in step with mission progress.
      if (lastMarkerRefresh.current !== store.completed.length) {
        lastMarkerRefresh.current = store.completed.length
        refreshWorldMarkers(w, store.completed)
        saveGame({
          money: store.money,
          completed: store.completed,
          sigils: collected.current,
          ownedWeapons: p.owned.map((v, i) => (v ? i : -1)).filter((i) => i >= 0),
          stats: { ...w.stats },
        })
      }
    }
  })

  return null
}

/** Give the player a weapon (used by shops and mission rewards). */
export function grantWeapon(idx: number, ammo = 60) {
  const w = getWorld()
  w.player.owned[idx] = true
  w.player.ammo[idx] += ammo
  w.player.clip[idx] = WEAPONS[idx].clip
  useGame.setState({ ownedWeapons: [...w.player.owned] })
}

export function healPlayer() {
  const w = getWorld()
  w.player.health = PLAYER.maxHealth
  w.player.armor = PLAYER.maxArmor
}
