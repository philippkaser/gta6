import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  BoxGeometry, Color, CylinderGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4,
  MeshPhysicalMaterial, MeshStandardMaterial, Object3D,
} from 'three'
import { VEHICLES, WEAPONS, domainOf } from '../game/defs'
import { getWorld } from '../game/world/runtime'
import { buildCar, buildPedRig, buildRotor } from '../three/geometry'
import { applyDamageDeformation } from '../three/materials'
import { primeInstanceColors, uploadInstances } from '../three/instancing'

const dummy = new Object3D()
const dummy2 = new Object3D()
const tmpColor = new Color()
const matA = new Matrix4()
const matB = new Matrix4()

const PER_ARCHETYPE = 26
const MAX_WHEELS = 108 * 4
const MAX_LIGHTS = 108 * 2
const MAX_ROTORS = 8

/* ---------------------------------------------------------------- vehicles */

export function VehicleMeshes() {
  const world = getWorld()

  const geos = useMemo(() => {
    const built = VEHICLES.map((d) => buildCar(d))
    // Each archetype gets its own instanced damage buffer.
    for (const g of built) {
      g.body.setAttribute('aDamage', new InstancedBufferAttribute(new Float32Array(PER_ARCHETYPE), 1))
    }
    return built
  }, [])
  const paintMat = useMemo(
    () =>
      applyDamageDeformation(
        new MeshPhysicalMaterial({
          color: 0xffffff, metalness: 0.55, roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.14,
        }),
      ),
    [],
  )
  const trimMat = useMemo(
    () => new MeshPhysicalMaterial({ color: 0x11131a, metalness: 0.8, roughness: 0.16, clearcoat: 0.6 }),
    [],
  )
  const tyreMat = useMemo(() => new MeshStandardMaterial({ color: 0x121214, roughness: 0.95 }), [])
  const rimMat = useMemo(() => new MeshStandardMaterial({ color: 0xb9bec7, metalness: 0.95, roughness: 0.24 }), [])
  const glowMat = useMemo(
    () => new MeshStandardMaterial({ color: 0x222222, emissive: 0xffffff, emissiveIntensity: 3.2, roughness: 1 }),
    [],
  )
  const tailMat = useMemo(
    () => new MeshStandardMaterial({ color: 0x220000, emissive: 0xffffff, emissiveIntensity: 3.6, roughness: 1 }),
    [],
  )

  const tyreGeo = useMemo(() => {
    const g = new CylinderGeometry(1, 1, 1, 16, 1)
    g.rotateZ(Math.PI / 2)
    return g
  }, [])
  const rimGeo = useMemo(() => {
    const g = new CylinderGeometry(0.66, 0.66, 1.02, 10, 1)
    g.rotateZ(Math.PI / 2)
    return g
  }, [])
  const lightGeo = useMemo(() => new BoxGeometry(1, 1, 1), [])
  const mainRotorGeo = useMemo(() => buildRotor(4, 1), [])
  const tailRotorGeo = useMemo(() => buildRotor(3, 1), [])

  const bodyRefs = useRef<(InstancedMesh | null)[]>([])
  const trimRefs = useRef<(InstancedMesh | null)[]>([])
  const tyreRef = useRef<InstancedMesh>(null)
  const rimRef = useRef<InstancedMesh>(null)
  const headRef = useRef<InstancedMesh>(null)
  const tailRef = useRef<InstancedMesh>(null)
  const mainRotorRef = useRef<InstancedMesh>(null)
  const tailRotorRef = useRef<InstancedMesh>(null)

  useLayoutEffect(() => {
    for (const m of bodyRefs.current) primeInstanceColors(m)
    primeInstanceColors(headRef.current)
    primeInstanceColors(tailRef.current)
  }, [])

  useFrame(() => {
    const w = getWorld()
    const night = w.clock < 6.6 || w.clock > 18.4 || w.weather > 0.6
    const counts = new Array(VEHICLES.length).fill(0)
    let wheelN = 0
    let headN = 0
    let tailN = 0
    let rotorN = 0

    for (const v of w.vehicles) {
      if (!v.alive) continue
      const slot = counts[v.def]
      if (slot >= PER_ARCHETYPE) continue
      counts[v.def] = slot + 1

      const g = geos[v.def]
      dummy.position.set(v.x, v.y, v.z)
      dummy.rotation.order = 'YXZ'
      dummy.rotation.set(v.pitch, v.heading, v.roll)
      dummy.scale.setScalar(1)
      dummy.updateMatrix()
      matA.copy(dummy.matrix)

      const body = bodyRefs.current[v.def]
      const trim = trimRefs.current[v.def]
      if (body) {
        body.setMatrixAt(slot, matA)
        const wear = v.exploded ? 0.12 : Math.max(0.35, Math.min(1, v.health / VEHICLES[v.def].health + 0.35))
        tmpColor.setRGB(v.color[0] * wear, v.color[1] * wear, v.color[2] * wear)
        body.setColorAt(slot, tmpColor)
        const damageAttr = body.geometry.getAttribute('aDamage') as InstancedBufferAttribute | undefined
        if (damageAttr) {
          const hurt = 1 - Math.max(0, Math.min(1, v.health / VEHICLES[v.def].health))
          damageAttr.setX(slot, v.exploded ? 1 : hurt * hurt)
          damageAttr.needsUpdate = true
        }
      }
      if (trim) trim.setMatrixAt(slot, matA)

      // ---- rotors
      if (g.rotorMain && rotorN < MAX_ROTORS) {
        const span = g.rotorSpan ?? 4
        dummy2.position.set(g.rotorMain[0], g.rotorMain[1], g.rotorMain[2])
        dummy2.rotation.set(0, v.rotor, 0)
        dummy2.scale.set(span, 1, span)
        dummy2.updateMatrix()
        matB.multiplyMatrices(matA, dummy2.matrix)
        mainRotorRef.current?.setMatrixAt(rotorN, matB)

        if (g.rotorTail) {
          dummy2.position.set(g.rotorTail[0], g.rotorTail[1], g.rotorTail[2])
          dummy2.rotation.set(0, 0, v.rotor * 2.4)
          dummy2.rotation.order = 'YXZ'
          dummy2.scale.set(span * 0.22, 1, span * 0.22)
          dummy2.updateMatrix()
          matB.multiplyMatrices(matA, dummy2.matrix)
          tailRotorRef.current?.setMatrixAt(rotorN, matB)
        }
        rotorN++
      }

      // ---- wheels
      const steerFront = v.wheelAngle
      for (let i = 0; i < g.wheelOffsets.length && wheelN < MAX_WHEELS; i++) {
        const off = g.wheelOffsets[i]
        dummy2.position.set(off[0], off[1], off[2])
        dummy2.rotation.order = 'YXZ'
        dummy2.rotation.set(v.exploded ? 0 : -v.wheelSpin, i < 2 ? steerFront : 0, 0)
        dummy2.scale.set(g.wheelRadius * 0.62, g.wheelRadius, g.wheelRadius)
        dummy2.updateMatrix()
        matB.multiplyMatrices(matA, dummy2.matrix)
        tyreRef.current?.setMatrixAt(wheelN, matB)
        rimRef.current?.setMatrixAt(wheelN, matB)
        wheelN++
      }

      // ---- lamps
      const domain = domainOf(VEHICLES[v.def])
      const headOn = (night || v.lightsOn || domain === 'air') && !v.exploded
      for (const off of g.headlightOffsets) {
        if (headN >= MAX_LIGHTS) break
        dummy2.position.set(off[0], off[1], off[2])
        dummy2.rotation.set(0, 0, 0)
        dummy2.scale.set(0.3, 0.13, 0.1)
        dummy2.updateMatrix()
        matB.multiplyMatrices(matA, dummy2.matrix)
        headRef.current?.setMatrixAt(headN, matB)
        const isSiren = VEHICLES[v.def].emergency === 'police' && v.sirenOn
        if (isSiren) {
          const flash = Math.sin(v.sirenPhase * 9) > 0
          tmpColor.setRGB(flash ? 1 : 0.05, 0.05, flash ? 0.05 : 1)
        } else {
          tmpColor.setScalar(headOn ? 1 : 0.015)
        }
        headRef.current?.setColorAt(headN, tmpColor)
        headN++
      }
      for (const off of g.taillightOffsets) {
        if (tailN >= MAX_LIGHTS) break
        dummy2.position.set(off[0], off[1], off[2])
        dummy2.rotation.set(0, 0, 0)
        dummy2.scale.set(0.28, 0.12, 0.08)
        dummy2.updateMatrix()
        matB.multiplyMatrices(matA, dummy2.matrix)
        tailRef.current?.setMatrixAt(tailN, matB)
        const braking = v.braking > 0.1 || (v.occupant === 'player' && v.throttle < -0.05)
        const lit = braking ? 1 : headOn ? 0.34 : 0.03
        tmpColor.setRGB(lit, lit * 0.06, lit * 0.04)
        tailRef.current?.setColorAt(tailN, tmpColor)
        tailN++
      }
    }

    // Draw exactly the instances in use. Leaving the pools at full size meant
    // submitting hundreds of zero-scale cars every frame.
    for (let d = 0; d < VEHICLES.length; d++) {
      const body = bodyRefs.current[d]
      const trim = trimRefs.current[d]
      if (body) body.count = counts[d]
      if (trim) trim.count = counts[d]
      uploadInstances(body, counts[d])
      uploadInstances(trim, counts[d])
    }
    if (tyreRef.current) tyreRef.current.count = wheelN
    if (rimRef.current) rimRef.current.count = wheelN
    if (headRef.current) headRef.current.count = headN
    if (tailRef.current) tailRef.current.count = tailN
    if (mainRotorRef.current) mainRotorRef.current.count = rotorN
    if (tailRotorRef.current) tailRotorRef.current.count = rotorN

    uploadInstances(tyreRef.current, wheelN)
    uploadInstances(rimRef.current, wheelN)
    uploadInstances(headRef.current, headN)
    uploadInstances(tailRef.current, tailN)
    uploadInstances(mainRotorRef.current, rotorN)
    uploadInstances(tailRotorRef.current, rotorN)
    void world
  })

  return (
    <group>
      {VEHICLES.map((_, i) => (
        <group key={i}>
          <instancedMesh
            ref={(el) => {
              bodyRefs.current[i] = el
            }}
            args={[geos[i].body, paintMat, PER_ARCHETYPE]}
            castShadow
            receiveShadow
            frustumCulled={false}
          />
          <instancedMesh
            ref={(el) => {
              trimRefs.current[i] = el
            }}
            args={[geos[i].trim, trimMat, PER_ARCHETYPE]}
            castShadow
            frustumCulled={false}
          />
        </group>
      ))}
      <instancedMesh ref={tyreRef} args={[tyreGeo, tyreMat, MAX_WHEELS]} castShadow frustumCulled={false} />
      <instancedMesh ref={rimRef} args={[rimGeo, rimMat, MAX_WHEELS]} frustumCulled={false} />
      <instancedMesh ref={headRef} args={[lightGeo, glowMat, MAX_LIGHTS]} frustumCulled={false} />
      <instancedMesh ref={tailRef} args={[lightGeo, tailMat, MAX_LIGHTS]} frustumCulled={false} />
      <instancedMesh ref={mainRotorRef} args={[mainRotorGeo, trimMat, MAX_ROTORS]} castShadow frustumCulled={false} />
      <instancedMesh ref={tailRotorRef} args={[tailRotorGeo, trimMat, MAX_ROTORS]} frustumCulled={false} />
    </group>
  )
}

/* -------------------------------------------------------------------- peds */

const SHIRTS: [number, number, number][] = [
  [0.85, 0.24, 0.3], [0.16, 0.42, 0.78], [0.95, 0.82, 0.3], [0.2, 0.66, 0.45],
  [0.9, 0.9, 0.92], [0.14, 0.15, 0.18], [0.8, 0.45, 0.15], [0.62, 0.3, 0.75],
  [0.35, 0.72, 0.78], [0.94, 0.55, 0.66],
  [0.08, 0.12, 0.32], // 10 police
  [0.22, 0.2, 0.2], //  11 mission enemy
  [0.72, 0.08, 0.12], // 12 Red crew
  [0.1, 0.24, 0.68], // 13 Blue crew
  [0.86, 0.68, 0.12], // 14 Gold crew
]
const PANTS: [number, number, number][] = [
  [0.16, 0.18, 0.26], [0.3, 0.3, 0.34], [0.42, 0.34, 0.24], [0.1, 0.1, 0.12],
  [0.55, 0.52, 0.46], [0.2, 0.26, 0.36], [0.14, 0.14, 0.16], [0.24, 0.24, 0.28],
  [0.18, 0.2, 0.24], [0.3, 0.28, 0.24], [0.12, 0.13, 0.2], [0.16, 0.16, 0.18],
  [0.13, 0.12, 0.14], [0.14, 0.16, 0.24], [0.2, 0.18, 0.14],
]
const SKIN: [number, number, number][] = [
  [0.94, 0.79, 0.66], [0.83, 0.64, 0.49], [0.66, 0.46, 0.33], [0.45, 0.3, 0.21],
  [0.32, 0.2, 0.14], [0.98, 0.86, 0.76],
]

const MAX_PED_INST = 168

export function PedMeshes() {
  const rig = useMemo(() => buildPedRig(), [])
  const skinMat = useMemo(() => new MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }), [])
  const clothMat = useMemo(() => new MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), [])

  const torso = useRef<InstancedMesh>(null)
  const head = useRef<InstancedMesh>(null)
  const armL = useRef<InstancedMesh>(null)
  const armR = useRef<InstancedMesh>(null)
  const legL = useRef<InstancedMesh>(null)
  const legR = useRef<InstancedMesh>(null)

  useLayoutEffect(() => {
    for (const m of [torso, head, armL, armR, legL, legR]) primeInstanceColors(m.current)
  }, [])

  useFrame(() => {
    const w = getWorld()
    let n = 0
    for (const p of w.peds) {
      if (!p.alive || n >= MAX_PED_INST) continue
      const s = p.scale
      const dead = p.state === 'dead'
      const fall = dead ? p.fallen : 0
      const lean = fall * Math.PI * 0.5
      const drop = fall * 0.75

      dummy.position.set(p.x, p.y + (1 - fall) * 0 - drop * 0.55, p.z)
      dummy.rotation.order = 'YXZ'
      dummy.rotation.set(-lean, p.heading, 0)
      dummy.scale.setScalar(s)
      dummy.updateMatrix()
      matA.copy(dummy.matrix)

      const gait = Math.min(1, Math.abs(p.speed) / 5) * (dead ? 0 : 1)
      const swing = Math.sin(p.anim * 4.2) * gait * 0.85
      const bob = Math.abs(Math.sin(p.anim * 4.2)) * gait * 0.05

      const put = (
        mesh: InstancedMesh | null, x: number, y: number, z: number, rx: number, rz = 0,
      ) => {
        if (!mesh) return
        dummy2.position.set(x, y + bob, z)
        dummy2.rotation.order = 'YXZ'
        dummy2.rotation.set(rx, 0, rz)
        dummy2.scale.setScalar(1)
        dummy2.updateMatrix()
        matB.multiplyMatrices(matA, dummy2.matrix)
        mesh.setMatrixAt(n, matB)
      }

      put(torso.current, 0, 0.98, 0, 0)
      put(head.current, 0, 1.5, 0, dead ? 0.3 : Math.sin(p.anim * 2) * 0.05)
      const aimUp = p.state === 'combat' ? -1.2 : 0
      put(armL.current, 0.29, 1.44, 0, aimUp !== 0 ? aimUp : -swing, 0.06)
      put(armR.current, -0.29, 1.44, 0, aimUp !== 0 ? aimUp : swing, -0.06)
      put(legL.current, 0.12, 0.86, 0, swing * 0.9)
      put(legR.current, -0.12, 0.86, 0, -swing * 0.9)

      const shirt = SHIRTS[p.outfit % SHIRTS.length]
      const pants = PANTS[p.outfit % PANTS.length]
      const skin = SKIN[p.skin % SKIN.length]
      const dim = dead ? 0.55 : 1
      torso.current?.setColorAt(n, tmpColor.setRGB(shirt[0] * dim, shirt[1] * dim, shirt[2] * dim))
      head.current?.setColorAt(n, tmpColor.setRGB(skin[0] * dim, skin[1] * dim, skin[2] * dim))
      armL.current?.setColorAt(n, tmpColor.setRGB(shirt[0] * dim, shirt[1] * dim, shirt[2] * dim))
      armR.current?.setColorAt(n, tmpColor.setRGB(shirt[0] * dim, shirt[1] * dim, shirt[2] * dim))
      legL.current?.setColorAt(n, tmpColor.setRGB(pants[0] * dim, pants[1] * dim, pants[2] * dim))
      legR.current?.setColorAt(n, tmpColor.setRGB(pants[0] * dim, pants[1] * dim, pants[2] * dim))
      n++
    }

    for (const m of [torso.current, head.current, armL.current, armR.current, legL.current, legR.current]) {
      if (!m) continue
      m.count = n
      uploadInstances(m, n)
    }
  })

  const common = { castShadow: true, frustumCulled: false as const }
  return (
    <group>
      <instancedMesh ref={torso} args={[rig.torso, clothMat, MAX_PED_INST]} {...common} />
      <instancedMesh ref={head} args={[rig.head, skinMat, MAX_PED_INST]} {...common} />
      <instancedMesh ref={armL} args={[rig.arm, clothMat, MAX_PED_INST]} {...common} />
      <instancedMesh ref={armR} args={[rig.arm, clothMat, MAX_PED_INST]} {...common} />
      <instancedMesh ref={legL} args={[rig.leg, clothMat, MAX_PED_INST]} {...common} />
      <instancedMesh ref={legR} args={[rig.leg, clothMat, MAX_PED_INST]} {...common} />
    </group>
  )
}

/* ------------------------------------------------------------------ player */

export function PlayerAvatar() {
  const rig = useMemo(() => buildPedRig(), [])
  const group = useRef<Group>(null)
  const armLRef = useRef<Group>(null)
  const armRRef = useRef<Group>(null)
  const legLRef = useRef<Group>(null)
  const legRRef = useRef<Group>(null)
  const gunRef = useRef<Group>(null)

  const jacket = useMemo(
    () => new MeshStandardMaterial({ color: 0x1d2333, roughness: 0.68, metalness: 0.06 }),
    [],
  )
  const shirt = useMemo(() => new MeshStandardMaterial({ color: 0xd9e2ef, roughness: 0.85 }), [])
  const skin = useMemo(() => new MeshStandardMaterial({ color: 0xd9a882, roughness: 0.7 }), [])
  const gunMat = useMemo(() => new MeshStandardMaterial({ color: 0x1a1a1e, metalness: 0.85, roughness: 0.32 }), [])
  const gunGeo = useMemo(() => new BoxGeometry(0.09, 0.14, 0.42), [])

  useFrame(() => {
    const w = getWorld()
    const p = w.player
    const g = group.current
    if (!g) return

    const hidden = p.inVehicle >= 0
    g.scale.setScalar(hidden ? 0 : 1)
    if (hidden) return

    const crouch = p.crouching ? 0.28 : 0
    g.position.set(p.x, p.y - crouch, p.z)
    g.rotation.order = 'YXZ'
    g.rotation.set(0, p.heading, 0)

    const dead = p.dead > 0
    if (dead) {
      g.rotation.x = -Math.min(Math.PI / 2, p.dead * 3)
      g.position.y = p.y - Math.min(0.55, p.dead * 1.6)
    }

    const gait = Math.min(1, p.speed / 7)
    const swing = Math.sin(p.anim * 4.4) * gait * 0.95
    const aiming = p.aiming || p.fireCd > 0.02

    if (armLRef.current) armLRef.current.rotation.x = aiming ? -1.45 + w.cam.pitch * 0.5 : -swing
    if (armRRef.current) armRRef.current.rotation.x = aiming ? -1.35 + w.cam.pitch * 0.5 : swing
    if (legLRef.current) legLRef.current.rotation.x = swing * 0.9
    if (legRRef.current) legRRef.current.rotation.x = -swing * 0.9
    if (gunRef.current) {
      gunRef.current.visible = p.weapon >= 2 && !dead
      gunRef.current.rotation.x = aiming ? w.cam.pitch : -0.9
      const def = WEAPONS[p.weapon]
      const len = def.projectile ? 1.5 : def.rpm > 600 ? 1.25 : 1
      gunRef.current.scale.set(1, 1, len)
    }
  })

  return (
    <group ref={group} castShadow>
      <mesh geometry={rig.torso} material={jacket} position={[0, 0.98, 0]} castShadow />
      <mesh geometry={rig.head} material={skin} position={[0, 1.5, 0]} castShadow />
      <group ref={armLRef} position={[0.29, 1.44, 0]}>
        <mesh geometry={rig.arm} material={jacket} castShadow />
        <group ref={gunRef} position={[-0.02, -0.5, 0.16]}>
          <mesh geometry={gunGeo} material={gunMat} castShadow />
        </group>
      </group>
      <group ref={armRRef} position={[-0.29, 1.44, 0]}>
        <mesh geometry={rig.arm} material={jacket} castShadow />
      </group>
      <group ref={legLRef} position={[0.12, 0.86, 0]}>
        <mesh geometry={rig.leg} material={shirt} castShadow />
      </group>
      <group ref={legRRef} position={[-0.12, 0.86, 0]}>
        <mesh geometry={rig.leg} material={shirt} castShadow />
      </group>
    </group>
  )
}
