import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { AdditiveBlending, ConeGeometry, Mesh, ShaderMaterial, Vector3 } from 'three'
import { VEHICLES, domainOf } from '../game/defs'
import { getWorld } from '../game/world/runtime'
import { env } from '../three/env'
import { useGame } from '../game/state'

/**
 * Light shafts as geometry rather than a post pass: a cone whose alpha falls off
 * from the axis and along its length. Cheap, works from inside the cone, and
 * lets headlights and the police searchlight actually read at night.
 */
function coneMaterial(tint: [number, number, number]) {
  return new ShaderMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: 2,
    uniforms: {
      uTint: { value: new Vector3(...tint) },
      uStrength: { value: 1 },
      uNight: env.uNight,
      uWeather: env.uWeather,
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vLocal;
      uniform vec3 uTint;
      uniform float uStrength, uNight, uWeather;
      void main() {
        // Geometry is a unit cone: apex at z = 0, base at z = 1, radius 1 at the base.
        float t = clamp(vLocal.z, 0.0, 1.0);
        float radius = max(t, 0.001);
        float r = clamp(length(vLocal.xy) / radius, 0.0, 1.0);

        float core = pow(1.0 - r, 2.4);
        float reach = pow(1.0 - t, 1.3);
        // Fog and darkness are what make a beam visible at all.
        float medium = 0.25 + uNight * 0.75 + uWeather * 0.5;
        float a = core * reach * medium * uStrength * 0.5;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uTint * a, a);
      }
    `,
  })
}

/** Unit cone: apex at the origin, opening along +Z, base radius 1 at z = 1. */
function unitCone() {
  const g = new ConeGeometry(1, 1, 24, 1, true)
  g.translate(0, -0.5, 0) // apex at origin, base at y = -1
  g.rotateX(Math.PI / 2) // apex at origin, base at z = +1
  return g
}

const forward = new Vector3()

export function LightCones() {
  const enabled = useGame((s) => s.settings.volumetricLights)
  const quality = useGame((s) => s.settings.quality)
  const geo = useMemo(() => unitCone(), [])
  const headMat = useMemo(() => coneMaterial([1, 0.9, 0.72]), [])
  const searchMat = useMemo(() => coneMaterial([0.85, 0.92, 1]), [])

  const headA = useRef<Mesh>(null)
  const headB = useRef<Mesh>(null)
  const search = useRef<Mesh>(null)

  useFrame(() => {
    const w = getWorld()
    const p = w.player
    const veh = p.inVehicle >= 0 ? w.vehicles[p.inVehicle] : null
    const night = env.uNight.value
    const show = enabled && quality !== 'low' && (night > 0.15 || w.weather > 0.5)

    // ---- the player's own headlights
    for (const [i, ref] of [headA, headB].entries()) {
      const mesh = ref.current
      if (!mesh) continue
      const on = show && !!veh && !veh.exploded && domainOf(VEHICLES[veh.def]) !== 'water'
      // Scaled to nothing rather than hidden: an object that is never drawn has
      // never had its shader compiled, and the first frame it appears stalls.
      if (!on || !veh) {
        mesh.scale.setScalar(0)
        continue
      }
      const def = VEHICLES[veh.def]
      const fx = Math.sin(veh.heading)
      const fz = Math.cos(veh.heading)
      const rx = Math.cos(veh.heading)
      const rz = -Math.sin(veh.heading)
      const side = i === 0 ? 1 : -1
      const length = 30
      const spread = 4.6
      mesh.position.set(
        veh.x + fx * def.len * 0.5 + rx * def.wid * 0.3 * side,
        veh.y + def.hgt + def.wheelR * 0.7,
        veh.z + fz * def.len * 0.5 + rz * def.wid * 0.3 * side,
      )
      forward.set(veh.x + fx * length, veh.y + 0.1, veh.z + fz * length)
      mesh.lookAt(forward)
      mesh.scale.set(spread, spread, length)
      ;(mesh.material as ShaderMaterial).uniforms.uStrength.value = 1
    }

    // ---- police searchlight from the nearest pursuit helicopter
    const beam = search.current
    if (beam) {
      let heli = null
      for (const v of w.vehicles) {
        if (!v.alive || !v.chasing) continue
        if (domainOf(VEHICLES[v.def]) !== 'air') continue
        heli = v
        break
      }
      const on = enabled && quality !== 'low' && !!heli
      if (!on) beam.scale.setScalar(0)
      if (on && heli) {
        const drop = Math.max(6, heli.y)
        beam.position.set(heli.x, heli.y - 1, heli.z)
        beam.lookAt(p.x, 0, p.z)
        const spread = Math.max(5, drop * 0.24)
        beam.scale.set(spread, spread, drop * 1.25)
        ;(beam.material as ShaderMaterial).uniforms.uStrength.value = 1.5
      }
    }
  })

  return (
    <group>
      <mesh ref={headA} geometry={geo} material={headMat} frustumCulled={false} renderOrder={7} />
      <mesh ref={headB} geometry={geo} material={headMat} frustumCulled={false} renderOrder={7} />
      <mesh ref={search} geometry={geo} material={searchMat} frustumCulled={false} renderOrder={7} />
    </group>
  )
}
