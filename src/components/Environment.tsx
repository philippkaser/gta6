import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshStandardMaterial,
  PMREMGenerator, PlaneGeometry, Scene, SphereGeometry, SpotLight, Vector3,
} from 'three'
import { HALF, WATER_Y, WORLD } from '../game/config'
import { VEHICLES } from '../game/defs'
import { getWorld } from '../game/world/runtime'
import { lightningFlash } from '../game/engine'
import { createGroundMaterial, createSkyMaterial, createWaterMaterial } from '../three/materials'
import { env, updateEnv } from '../three/env'
import { useGame } from '../game/state'

export function SkyDome() {
  const mat = useMemo(() => createSkyMaterial(), [])
  const geo = useMemo(() => new SphereGeometry(1, 32, 20), [])
  const ref = useRef<Mesh>(null)
  const { camera } = useThree()
  useFrame(() => {
    if (ref.current) ref.current.position.copy(camera.position)
  })
  return <mesh ref={ref} geometry={geo} material={mat} scale={4000} renderOrder={-1000} frustumCulled={false} />
}

/**
 * Bakes the live sky dome into a PMREM environment map. Without this, the
 * smooth/metallic surfaces in the scene — wet asphalt, car paint, glass — have
 * nothing to reflect and read as flat black at night.
 */
export function SkyEnvironment() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const quality = useGame((s) => s.settings.quality)
  const last = useRef({ clock: -99, weather: -99, at: -99 })

  const rig = useMemo(() => {
    const pmrem = new PMREMGenerator(gl)
    pmrem.compileEquirectangularShader()
    const capture = new Scene()
    const dome = new Mesh(new SphereGeometry(1, 24, 16), createSkyMaterial())
    dome.material.side = BackSide
    dome.scale.setScalar(80)
    capture.add(dome)
    return { pmrem, capture }
  }, [gl])

  useEffect(() => {
    return () => {
      rig.pmrem.dispose()
    }
  }, [rig])

  useFrame(({ clock: rClock }) => {
    const w = getWorld()
    // A PMREM bake is a cubemap render plus a blur chain — cheap in isolation,
    // very visible if it lands every few seconds. The sky moves slowly, so gate
    // it on both in-game change and a real-time floor.
    const now = rClock.elapsedTime
    const movedEnough =
      Math.abs(w.clock - last.current.clock) > 0.5 || Math.abs(w.weather - last.current.weather) > 0.18
    const settled = now - last.current.at > 8
    if (last.current.at > 0 && (!movedEnough || !settled)) return

    last.current = { clock: w.clock, weather: w.weather, at: now }
    const target = rig.pmrem.fromScene(rig.capture, 0.04)
    const previous = scene.environment
    scene.environment = target.texture
    scene.environmentIntensity = quality === 'low' ? 0.7 : 0.9
    if (previous) previous.dispose()
  })

  return null
}

export function Ground() {
  const w = getWorld()
  const mat = useMemo(() => createGroundMaterial(w.city), [w.city])
  const geo = useMemo(() => {
    const g = new PlaneGeometry(WORLD * 1.02, WORLD * 1.02, 1, 1)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  return <mesh geometry={geo} material={mat} receiveShadow position={[0, 0, 0]} frustumCulled={false} />
}

export function Ocean() {
  const mat = useMemo(() => createWaterMaterial(), [])
  const geo = useMemo(() => {
    const g = new PlaneGeometry(WORLD * 3, WORLD * 3, 220, 220)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  const ref = useRef<Mesh>(null)
  useFrame(() => {
    const w = getWorld()
    // Follow the player in coarse steps so the wave field never runs out.
    if (ref.current) {
      ref.current.position.x = Math.round(w.player.x / 200) * 200
      ref.current.position.z = Math.round(w.player.z / 200) * 200
    }
  })
  return <mesh ref={ref} geometry={geo} material={mat} position={[0, WATER_Y, 0]} renderOrder={-5} />
}

/** Sea floor so the ocean never reveals the void beneath it. */
export function Seabed() {
  const geo = useMemo(() => {
    const g = new PlaneGeometry(WORLD * 3, WORLD * 3, 1, 1)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  const mat = useMemo(
    () => new MeshStandardMaterial({ color: new Color(0.03, 0.06, 0.07), roughness: 1 }),
    [],
  )
  return <mesh geometry={geo} material={mat} position={[0, WATER_Y - 5, 0]} />
}

const sunTarget = new Vector3()

export function Lighting() {
  const sunRef = useRef<DirectionalLight>(null)
  const moonRef = useRef<DirectionalLight>(null)
  const hemiRef = useRef<HemisphereLight>(null)
  const headA = useRef<SpotLight>(null)
  const headB = useRef<SpotLight>(null)
  const scene = useThree((s) => s.scene)
  const quality = useGame((s) => s.settings.quality)
  const shadowSize = quality === 'ultra' ? 4096 : quality === 'high' ? 3072 : quality === 'medium' ? 1536 : 768
  // A tighter frustum means smaller shadow texels, which is what makes contact
  // shading read at ground level.
  const shadowRange = quality === 'low' ? 55 : quality === 'medium' ? 70 : quality === 'ultra' ? 100 : 85

  useMemo(() => {
    scene.fog = new Fog(0x8899aa, 60, 900)
  }, [scene])

  useFrame(() => {
    const w = getWorld()
    const s = updateEnv(w.clock, w.weather, w.time, w.wind, lightningFlash(w))
    const p = w.player

    if (scene.fog && 'color' in scene.fog) {
      const fog = scene.fog as Fog
      fog.color.copy(env.uFogColor.value)
      fog.near = 40 + (1 - w.weather) * 90
      fog.far = 340 + (1 - w.weather) * 900 - s.night * 120
    }

    const sun = sunRef.current
    if (sun) {
      sun.position.set(p.x + s.sun.x * 180, s.sun.y * 180 + 4, p.z + s.sun.z * 180)
      sunTarget.set(p.x, 0, p.z)
      sun.target.position.copy(sunTarget)
      sun.target.updateMatrixWorld()
      // Never toggle `visible` on a light: three bakes the light counts into
      // every program's cache key, so flipping one recompiles every material in
      // the scene. Fade the intensity instead.
      sun.intensity = s.sunIntensity
      sun.color.copy(env.uSunColor.value)
      const cam = sun.shadow.camera
      cam.left = -shadowRange
      cam.right = shadowRange
      cam.top = shadowRange
      cam.bottom = -shadowRange
      cam.near = 20
      cam.far = 460
      cam.updateProjectionMatrix()
    }

    const moon = moonRef.current
    if (moon) {
      moon.position.set(p.x - s.sun.x * 170, -s.sun.y * 170 + 4, p.z - s.sun.z * 170)
      moon.target.position.set(p.x, 0, p.z)
      moon.target.updateMatrixWorld()
      moon.intensity = s.moonIntensity
    }

    const hemi = hemiRef.current
    if (hemi) {
      hemi.intensity = s.ambient
      hemi.color.copy(env.uAmbient.value)
      hemi.groundColor.setRGB(0.1, 0.09, 0.1)
    }

    // Headlights on the player's car — the only dynamic spotlights in the scene.
    const veh = p.inVehicle >= 0 ? w.vehicles[p.inVehicle] : null
    const wantLights = !!veh && (s.night > 0.25 || w.weather > 0.55)
    for (const [i, ref] of [headA, headB].entries()) {
      const l = ref.current
      if (!l) continue
      // Same reason: dim to nothing rather than hiding it.
      l.intensity = wantLights ? 80 : 0
      if (!veh || !wantLights) continue
      const def = VEHICLES[veh.def]
      const fx = Math.sin(veh.heading)
      const fz = Math.cos(veh.heading)
      const rx = Math.cos(veh.heading)
      const rz = -Math.sin(veh.heading)
      const side = i === 0 ? 1 : -1
      const ox = veh.x + fx * def.len * 0.5 + rx * def.wid * 0.32 * side
      const oz = veh.z + fz * def.len * 0.5 + rz * def.wid * 0.32 * side
      l.position.set(ox, veh.y + def.hgt + def.wheelR * 0.8, oz)
      l.target.position.set(ox + fx * 34, veh.y + 0.1, oz + fz * 34)
      l.target.updateMatrixWorld()
    }
  })

  return (
    <>
      <hemisphereLight ref={hemiRef} args={[0x88aaff, 0x181418, 0.5]} />
      <directionalLight
        ref={sunRef}
        castShadow
        intensity={2.4}
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-bias={-0.00035}
        shadow-normalBias={0.028}
      />
      <directionalLight ref={moonRef} intensity={0.25} color={0x93a8dd} />
      <spotLight
        ref={headA}
        intensity={0}
        distance={62}
        angle={0.52}
        penumbra={0.62}
        color={0xfff2d8}
        decay={1.35}
      />
      <spotLight
        ref={headB}
        intensity={0}
        distance={62}
        angle={0.52}
        penumbra={0.62}
        color={0xfff2d8}
        decay={1.35}
      />
    </>
  )
}

export const WORLD_HALF = HALF
