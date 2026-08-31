import { Canvas } from '@react-three/fiber'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ACESFilmicToneMapping, PCFSoftShadowMap } from 'three'
import { GameLoop } from './components/GameLoop'
import { Warmup } from './components/Warmup'
import { Ground, Lighting, Ocean, Seabed, SkyDome, SkyEnvironment } from './components/Environment'
import { CityMeshes } from './components/City'
import { PedMeshes, PlayerAvatar, VehicleMeshes } from './components/Actors'
import {
  ExplosionFx, MarkerFx, ParticleFx, PickupFx, PostFx, SkidFx, TracerFx,
} from './components/Effects'
import { LightCones } from './components/Volumetrics'
import { HUD } from './ui/HUD'
import { ControlsScreen, PauseMenu, ShopScreen, TitleScreen } from './ui/Menus'
import { buildCity, randomRoadPoint } from './game/world/city'
import { sidewalkNear } from './game/systems/collision'
import { createWorld, getWorld, hasWorld } from './game/world/runtime'
import { resetSystems, seedCollectibles, seedPickups, seedWeapons } from './game/engine'
import { refreshWorldMarkers } from './game/systems/missions'
import { attachInput, exitPointerLock, onKey, requestPointerLock } from './game/input'
import { initAudio, resumeAudio, setStation, setTrackListener, setVolumes, sfx } from './game/audio'
import { loadGame, useGame } from './game/state'

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null)
  const [worldReady, setWorldReady] = useState(false)
  const screen = useGame((s) => s.screen)
  const settings = useGame((s) => s.settings)

  /* ---- build the city once, off the first paint */
  useEffect(() => {
    let cancelled = false
    const build = async () => {
      const step = (p: number) => {
        if (!cancelled) useGame.setState({ loadProgress: p })
      }
      step(0.08)
      await new Promise((r) => setTimeout(r, 40))
      const city = buildCity()
      step(0.55)
      await new Promise((r) => setTimeout(r, 30))
      const w = createWorld(city)
      resetSystems(w)

      const save = loadGame()
      const collected = save?.sigils ?? []
      seedCollectibles(w, collected)
      seedPickups(w)
      seedWeapons(w)
      w.stats.sigils = collected.length

      if (save) {
        useGame.setState({
          money: save.money,
          completed: save.completed,
          sigils: collected.length,
        })
        for (const idx of save.ownedWeapons ?? []) w.player.owned[idx] = true
      }
      refreshWorldMarkers(w, save?.completed ?? [])

      const road = randomRoadPoint(city, { x: 0, z: 0 }, 0, 260)
      const start = sidewalkNear(city, road.x, road.z)
      w.player.x = start.x
      w.player.z = start.z
      w.player.invuln = 3
      w.cam.x = start.x
      w.cam.z = start.z + 8

      // Debug hook for automated harnesses; opt-in via ?capture=1.
      if (new URLSearchParams(location.search).has('capture')) {
        ;(window as unknown as { __nh: unknown }).__nh = w
      }

      step(1)
      if (cancelled) return
      setWorldReady(true)
      useGame.setState({ ready: true })
    }
    void build()
    return () => {
      cancelled = true
    }
  }, [])

  /* ---- input plumbing */
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const detach = attachInput(host)
    const offKey = onKey((code) => {
      const st = useGame.getState()
      if (code === 'Escape' || code === 'Tab') {
        if (st.screen === 'playing') {
          useGame.setState({ screen: 'paused' })
          exitPointerLock()
        } else if (st.screen === 'paused' || st.screen === 'map' || st.screen === 'shop') {
          resume()
        }
        sfx.uiClick()
      }
      if (code === 'KeyP' && st.screen === 'playing') {
        const w = getWorld()
        w.freeCam = !w.freeCam
        if (w.freeCam) {
          // Start the free camera where the player camera already is.
          w.cam.dist = 0
        }
        useGame.setState({ photoMode: w.freeCam })
        sfx.uiClick()
      }
      if (code === 'KeyM' && (st.screen === 'playing' || st.screen === 'map')) {
        if (st.screen === 'playing') {
          useGame.setState({ screen: 'map' })
          exitPointerLock()
        } else resume()
      }
      if (st.screen === 'playing' && (code === 'BracketLeft' || code === 'BracketRight')) {
        const next = (st.radio + (code === 'BracketRight' ? 1 : -1) + 7) % 7
        setStation(next)
        useGame.setState({ radio: next })
        sfx.uiMove()
      }
    })

    const onLockChange = () => {
      const st = useGame.getState()
      if (!document.pointerLockElement && st.screen === 'playing') {
        useGame.setState({ screen: 'paused' })
      }
    }
    document.addEventListener('pointerlockchange', onLockChange)

    return () => {
      detach()
      offKey()
      document.removeEventListener('pointerlockchange', onLockChange)
    }
  }, [])

  /* ---- audio volume + station labels */
  useEffect(() => {
    setVolumes(settings.masterVolume, settings.musicVolume, settings.sfxVolume)
  }, [settings.masterVolume, settings.musicVolume, settings.sfxVolume])

  useEffect(() => {
    setTrackListener((label) => useGame.setState({ radioTrack: label }))
  }, [])

  const resume = useCallback(() => {
    useGame.setState({ screen: 'playing' })
    resumeAudio()
    const host = hostRef.current
    if (host) requestPointerLock(host)
  }, [])

  const start = useCallback(() => {
    initAudio()
    resumeAudio()
    setVolumes(settings.masterVolume, settings.musicVolume, settings.sfxVolume)
    setStation(useGame.getState().radio)
    useGame.setState({ screen: 'playing' })
    const host = hostRef.current
    if (host) requestPointerLock(host)
    useGame.getState().notify('Welcome to Vice Coast', 'Head for a pink marker to pick up work.', 'mission')
  }, [settings.masterVolume, settings.musicVolume, settings.sfxVolume])

  const quality = settings.quality

  return (
    <div className="app" ref={hostRef}>
      {worldReady && hasWorld() && (
        <Canvas
          shadows={{ type: PCFSoftShadowMap }}
          dpr={quality === 'low' ? [0.7, 1] : quality === 'ultra' ? [1, 2] : [0.85, 1.6]}
          gl={{
            antialias: false,
            powerPreference: 'high-performance',
            stencil: false,
            // Opt-in only: lets an automated harness read the canvas back.
            preserveDrawingBuffer: new URLSearchParams(location.search).has('capture'),
            toneMapping: ACESFilmicToneMapping,
            toneMappingExposure: 1.05,
          }}
          camera={{ fov: 68, near: 0.28, far: 4200, position: [0, 6, 12] }}
          onCreated={({ camera }) => {
            const w = getWorld()
            camera.position.set(w.cam.x, w.cam.y, w.cam.z)
          }}
        >
          <GameLoop />
          <Warmup />
          <SkyDome />
          <SkyEnvironment />
          <Lighting />
          <Ground />
          <Seabed />
          <Ocean />
          <CityMeshes />
          <VehicleMeshes />
          <PedMeshes />
          <PlayerAvatar />
          <SkidFx />
          <PickupFx />
          <MarkerFx />
          <ParticleFx />
          <TracerFx />
          <ExplosionFx />
          <LightCones />
          <PostFx />
        </Canvas>
      )}

      <HUD />
      <div className="scanlines" />

      {screen === 'title' && <TitleScreen onStart={start} />}
      {screen === 'controls' && <ControlsScreen />}
      {(screen === 'paused' || screen === 'map') && <PauseMenu onResume={resume} />}
      {screen === 'shop' && <ShopScreen onClose={resume} />}
    </div>
  )
}
