import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  AdditiveBlending, BoxGeometry, Color, CylinderGeometry, Fog, InstancedBufferAttribute,
  InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, OctahedronGeometry,
  PlaneGeometry, RingGeometry, ShaderMaterial, SphereGeometry,
} from 'three'
import {
  Bloom, ChromaticAberration, EffectComposer, Noise, SMAA, Vignette,
} from '@react-three/postprocessing'
import { Vector2 } from 'three'
import { BlendFunction } from 'postprocessing'
import { getWorld } from '../game/world/runtime'
import { createParticleMaterial } from '../three/materials'
import { primeInstanceColors, uploadInstances } from '../three/instancing'
import { env } from '../three/env'
import { useGame } from '../game/state'

const dummy = new Object3D()
const tmpColor = new Color()

const MAX_PARTICLES = 1400
const MAX_TRACERS = 96
const MAX_EXPLOSIONS = 12
const MAX_PICKUPS = 160
const MAX_MARKERS = 40

function particleGeometry() {
  const g = new PlaneGeometry(1, 1)
  g.setAttribute('aAlpha', new InstancedBufferAttribute(new Float32Array(MAX_PARTICLES), 1))
  return g
}

export function ParticleFx() {
  const additiveGeo = useMemo(() => particleGeometry(), [])
  const alphaGeo = useMemo(() => particleGeometry(), [])
  const additiveMat = useMemo(() => createParticleMaterial(true), [])
  const alphaMat = useMemo(() => createParticleMaterial(false), [])
  const addRef = useRef<InstancedMesh>(null)
  const alphaRef = useRef<InstancedMesh>(null)
  const scene = useThree((s) => s.scene)

  useLayoutEffect(() => {
    primeInstanceColors(addRef.current)
    primeInstanceColors(alphaRef.current)
  }, [])

  useFrame(() => {
    const w = getWorld()
    let a = 0
    let b = 0
    const addAlpha = additiveGeo.getAttribute('aAlpha') as InstancedBufferAttribute
    const alphaAlpha = alphaGeo.getAttribute('aAlpha') as InstancedBufferAttribute

    for (const p of w.particles) {
      if (!p.alive) continue
      const t = Math.max(0, p.life / p.maxLife)
      const additive = p.kind === 0 || p.kind === 2
      const grow = p.kind === 1 ? 1 + (1 - t) * 2.6 : p.kind === 2 ? 0.6 + (1 - t) * 1.1 : 1
      const size = p.size * grow
      const sizeY = p.kind === 6 ? size * 13 : size

      let alpha: number
      if (p.kind === 2) alpha = Math.min(1, t * 2.2)
      else if (p.kind === 1) alpha = Math.min(0.55, t * 0.9)
      else if (p.kind === 6) alpha = 0.2
      else alpha = Math.min(1, t * 1.6)

      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(size, sizeY, 1)
      dummy.updateMatrix()

      if (additive) {
        if (a >= MAX_PARTICLES) continue
        addRef.current?.setMatrixAt(a, dummy.matrix)
        const fade = p.kind === 2 ? 1 + t * 2.2 : 1
        addRef.current?.setColorAt(a, tmpColor.setRGB(p.r * fade, p.g * fade, p.b * fade))
        addAlpha.setX(a, alpha)
        a++
      } else {
        if (b >= MAX_PARTICLES) continue
        alphaRef.current?.setMatrixAt(b, dummy.matrix)
        alphaRef.current?.setColorAt(b, tmpColor.setRGB(p.r, p.g, p.b))
        alphaAlpha.setX(b, alpha)
        b++
      }
    }

    addAlpha.clearUpdateRanges()
    alphaAlpha.clearUpdateRanges()
    if (a > 0) addAlpha.addUpdateRange(0, a)
    if (b > 0) alphaAlpha.addUpdateRange(0, b)
    addAlpha.needsUpdate = a > 0
    alphaAlpha.needsUpdate = b > 0

    // Draw and upload only the live particles. Forcing the full pool every frame
    // pushed a quarter of a megabyte of dead instances across the bus.
    if (addRef.current) addRef.current.count = a
    if (alphaRef.current) alphaRef.current.count = b
    uploadInstances(addRef.current, a)
    uploadInstances(alphaRef.current, b)

    // Custom shaders do not get three's automatic fog refresh every frame.
    const fog = scene.fog as Fog | null
    for (const mat of [additiveMat, alphaMat] as ShaderMaterial[]) {
      if (!fog) continue
      ;(mat.uniforms.fogColor.value as Color).copy(fog.color)
      mat.uniforms.fogNear.value = fog.near
      mat.uniforms.fogFar.value = fog.far
    }
  })

  return (
    <group>
      <instancedMesh ref={alphaRef} args={[alphaGeo, alphaMat, MAX_PARTICLES]} frustumCulled={false} renderOrder={10} />
      <instancedMesh ref={addRef} args={[additiveGeo, additiveMat, MAX_PARTICLES]} frustumCulled={false} renderOrder={11} />
    </group>
  )
}

const MAX_SKIDS = 420

/** Tyre marks: flat quads on the tarmac, fading as the rubber wears off. */
export function SkidFx() {
  const geo = useMemo(() => {
    const g = new PlaneGeometry(1, 1)
    g.rotateX(-Math.PI / 2)
    g.setAttribute('aAlpha', new InstancedBufferAttribute(new Float32Array(MAX_SKIDS), 1))
    return g
  }, [])
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        uniforms: {},
        vertexShader: /* glsl */ `
          attribute float aAlpha;
          varying vec2 vUv;
          varying float vAlpha;
          void main() {
            vUv = uv;
            vAlpha = aAlpha;
            vec4 p = vec4(position, 1.0);
            #ifdef USE_INSTANCING
              p = instanceMatrix * p;
            #endif
            gl_Position = projectionMatrix * modelViewMatrix * p;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          varying float vAlpha;
          void main() {
            // Soft along the width, so two ribbons read as tyre tracks.
            float across = 1.0 - smoothstep(0.25, 0.5, abs(vUv.x - 0.5));
            float along = 1.0 - smoothstep(0.3, 0.5, abs(vUv.y - 0.5));
            float a = across * along * vAlpha;
            if (a < 0.01) discard;
            gl_FragColor = vec4(vec3(0.03, 0.03, 0.035), a);
          }
        `,
      }),
    [],
  )
  const ref = useRef<InstancedMesh>(null)

  useFrame(() => {
    const w = getWorld()
    const alpha = geo.getAttribute('aAlpha') as InstancedBufferAttribute
    let n = 0
    for (const s of w.skids) {
      if (!s.alive || n >= MAX_SKIDS) continue
      dummy.position.set(s.x, 0.02, s.z)
      dummy.rotation.set(0, s.heading, 0)
      dummy.scale.set(s.width, 1, 0.5)
      dummy.updateMatrix()
      ref.current?.setMatrixAt(n, dummy.matrix)
      alpha.setX(n, Math.min(1, s.life / s.maxLife) * s.strength * 0.75)
      n++
    }
    alpha.clearUpdateRanges()
    if (n > 0) alpha.addUpdateRange(0, n)
    alpha.needsUpdate = n > 0
    if (ref.current) ref.current.count = n
    uploadInstances(ref.current, n)
  })

  return <instancedMesh ref={ref} args={[geo, mat, MAX_SKIDS]} frustumCulled={false} renderOrder={2} />
}

export function TracerFx() {
  const geo = useMemo(() => new BoxGeometry(1, 1, 1), [])
  const mat = useMemo(
    () => new MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false }),
    [],
  )
  const ref = useRef<InstancedMesh>(null)

  useFrame(() => {
    const w = getWorld()
    let n = 0
    for (const t of w.tracers) {
      if (!t.alive || n >= MAX_TRACERS) continue
      const dx = t.x1 - t.x0
      const dy = t.y1 - t.y0
      const dz = t.z1 - t.z0
      const len = Math.hypot(dx, dy, dz)
      dummy.position.set((t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2, (t.z0 + t.z1) / 2)
      dummy.lookAt(t.x1, t.y1, t.z1)
      dummy.scale.set(0.045, 0.045, Math.min(len, 90))
      dummy.updateMatrix()
      ref.current?.setMatrixAt(n, dummy.matrix)
      n++
    }
    if (ref.current) ref.current.count = n
    uploadInstances(ref.current, n)
  })

  return <instancedMesh ref={ref} args={[geo, mat, MAX_TRACERS]} frustumCulled={false} renderOrder={12} />
}

export function ExplosionFx() {
  const sphere = useMemo(() => new SphereGeometry(1, 16, 12), [])
  const ring = useMemo(() => {
    const g = new RingGeometry(0.75, 1, 40)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  const ballMat = useMemo(
    () => new MeshBasicMaterial({ color: 0xffb050, transparent: true, blending: AdditiveBlending, depthWrite: false }),
    [],
  )
  const ringMat = useMemo(
    () => new MeshBasicMaterial({ color: 0xffdcae, transparent: true, blending: AdditiveBlending, depthWrite: false, side: 2 }),
    [],
  )
  const ballRef = useRef<InstancedMesh>(null)
  const ringRef = useRef<InstancedMesh>(null)

  useLayoutEffect(() => {
    primeInstanceColors(ballRef.current)
    primeInstanceColors(ringRef.current)
  }, [])

  useFrame(() => {
    const w = getWorld()
    let n = 0
    for (const e of w.explosions) {
      if (e.t < 0 || n >= MAX_EXPLOSIONS) continue
      const t = Math.min(1, e.t / 1.1)
      const r = e.power * (2.2 + t * 9)
      dummy.position.set(e.x, e.y + t * 2.4, e.z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.setScalar(r * (1 - t * 0.35))
      dummy.updateMatrix()
      ballRef.current?.setMatrixAt(n, dummy.matrix)
      ballRef.current?.setColorAt(
        n,
        tmpColor.setRGB(1.4 * (1 - t), 0.8 * (1 - t) ** 1.6, 0.28 * (1 - t) ** 3),
      )

      dummy.position.set(e.x, 0.18, e.z)
      dummy.scale.setScalar(e.power * (3 + t * 26))
      dummy.updateMatrix()
      ringRef.current?.setMatrixAt(n, dummy.matrix)
      ringRef.current?.setColorAt(n, tmpColor.setScalar(Math.max(0, 0.9 - t * 1.1)))
      n++
    }
    if (ballRef.current) ballRef.current.count = n
    if (ringRef.current) ringRef.current.count = n
    uploadInstances(ballRef.current, n)
    uploadInstances(ringRef.current, n)
  })

  return (
    <group>
      <instancedMesh ref={ballRef} args={[sphere, ballMat, MAX_EXPLOSIONS]} frustumCulled={false} renderOrder={13} />
      <instancedMesh ref={ringRef} args={[ring, ringMat, MAX_EXPLOSIONS]} frustumCulled={false} renderOrder={13} />
    </group>
  )
}

const PICKUP_COLORS: Record<string, [number, number, number]> = {
  health: [0.15, 1, 0.4],
  armor: [0.3, 0.65, 1],
  ammo: [1, 0.75, 0.2],
  cash: [0.4, 1, 0.5],
  sigil: [1, 0.25, 0.85],
  mission: [1, 0.85, 0.2],
  weapon: [1, 0.45, 0.15],
}

export function PickupFx() {
  const geo = useMemo(() => new OctahedronGeometry(0.42, 0), [])
  const mat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.4, roughness: 0.35, metalness: 0.4,
      }),
    [],
  )
  const beamGeo = useMemo(() => {
    const g = new CylinderGeometry(0.55, 0.55, 5, 10, 1, true)
    g.translate(0, 2.5, 0)
    return g
  }, [])
  const beamMat = useMemo(
    () => new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, blending: AdditiveBlending, depthWrite: false, side: 2 }),
    [],
  )
  const ref = useRef<InstancedMesh>(null)
  const beamRef = useRef<InstancedMesh>(null)

  useLayoutEffect(() => {
    primeInstanceColors(ref.current)
    primeInstanceColors(beamRef.current)
  }, [])

  useFrame(() => {
    const w = getWorld()
    let n = 0
    for (const p of w.pickups) {
      if (!p.alive || n >= MAX_PICKUPS) continue
      if (Math.abs(p.x - w.player.x) > 260 || Math.abs(p.z - w.player.z) > 260) continue
      const c = PICKUP_COLORS[p.kind] ?? [1, 1, 1]
      dummy.position.set(p.x, p.y + Math.sin(p.spin) * 0.18, p.z)
      dummy.rotation.set(0.4, p.spin, 0)
      dummy.scale.setScalar(p.kind === 'sigil' ? 1.15 : 1)
      dummy.updateMatrix()
      ref.current?.setMatrixAt(n, dummy.matrix)
      ref.current?.setColorAt(n, tmpColor.setRGB(c[0], c[1], c[2]))

      dummy.position.set(p.x, 0, p.z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      beamRef.current?.setMatrixAt(n, dummy.matrix)
      beamRef.current?.setColorAt(n, tmpColor.setRGB(c[0], c[1], c[2]))
      n++
    }
    if (ref.current) ref.current.count = n
    if (beamRef.current) beamRef.current.count = n
    uploadInstances(ref.current, n)
    uploadInstances(beamRef.current, n)
  })

  return (
    <group>
      <instancedMesh ref={ref} args={[geo, mat, MAX_PICKUPS]} frustumCulled={false} />
      <instancedMesh ref={beamRef} args={[beamGeo, beamMat, MAX_PICKUPS]} frustumCulled={false} renderOrder={9} />
    </group>
  )
}

const MARKER_COLORS: Record<string, [number, number, number]> = {
  objective: [1, 0.85, 0.15],
  checkpoint: [0.2, 0.85, 1],
  mission: [1, 0.35, 0.75],
  activity: [0.4, 1, 0.55],
  shop: [0.6, 0.8, 1],
}

export function MarkerFx() {
  const geo = useMemo(() => {
    const g = new CylinderGeometry(1, 1, 16, 20, 1, true)
    g.translate(0, 8, 0)
    return g
  }, [])
  const mat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.2, blending: AdditiveBlending,
        depthWrite: false, side: 2,
      }),
    [],
  )
  const ref = useRef<InstancedMesh>(null)

  useFrame(() => {
    const w = getWorld()
    let n = 0
    for (const m of w.markers) {
      if (n >= MAX_MARKERS) continue
      if (Math.abs(m.x - w.player.x) > 400 || Math.abs(m.z - w.player.z) > 400) continue
      const c = MARKER_COLORS[m.kind] ?? [1, 1, 1]
      const pulse = 1 + Math.sin(w.time * 2.6) * 0.05
      dummy.position.set(m.x, 0, m.z)
      dummy.rotation.set(0, w.time * 0.4, 0)
      dummy.scale.set(m.r * pulse, 1, m.r * pulse)
      dummy.updateMatrix()
      ref.current?.setMatrixAt(n, dummy.matrix)
      ref.current?.setColorAt(n, tmpColor.setRGB(c[0], c[1], c[2]))
      n++
    }
    if (ref.current) ref.current.count = n
    uploadInstances(ref.current, n)
  })

  return <instancedMesh ref={ref} args={[geo, mat, MAX_MARKERS]} frustumCulled={false} renderOrder={8} />
}

export function PostFx() {
  const quality = useGame((s) => s.settings.quality)
  const bloomOn = useGame((s) => s.settings.bloom)
  const low = quality === 'low'
  const caOffset = useMemo(() => new Vector2(0.0007, 0.001), [])

  // No SSAO here on purpose: this version of `postprocessing` shares one depth
  // texture between the composer's input and output buffers, so an effect that
  // samples depth while writing colour forms a framebuffer feedback loop
  // (GL_INVALID_OPERATION). Contact darkening comes from the shadow map instead.
  const effects: JSX.Element[] = []
  if (bloomOn) {
    effects.push(
      <Bloom
        key="bloom"
        intensity={low ? 0.55 : 1.05}
        luminanceThreshold={0.5}
        luminanceSmoothing={0.28}
        mipmapBlur
        radius={0.74}
      />,
    )
  }
  if (!low) {
    effects.push(
      <ChromaticAberration key="ca" offset={caOffset} radialModulation modulationOffset={0.42} />,
    )
  }
  effects.push(<Vignette key="vig" eskil={false} offset={0.24} darkness={0.7} />)
  if (quality === 'high' || quality === 'ultra') effects.push(<SMAA key="smaa" />)
  if (!low) {
    effects.push(<Noise key="noise" premultiply blendFunction={BlendFunction.OVERLAY} opacity={0.04} />)
  }

  if (!effects.length) return null

  return (
    <EffectComposer multisampling={quality === 'ultra' ? 4 : 0} enableNormalPass={false}>
      {effects}
    </EffectComposer>
  )
}

export const ENV_REF = env
