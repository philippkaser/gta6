import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  BoxGeometry, BufferGeometry, Color, InstancedMesh, Material, Matrix4, MeshStandardMaterial,
  Object3D, PlaneGeometry, Vector3,
} from 'three'
import { CELL, D, GN, HALF } from '../game/config'
import type { Prop } from '../game/world/city'
import { getWorld } from '../game/world/runtime'
import { createBuildingMaterial, createNeonMaterial } from '../three/materials'
import { env } from '../three/env'
import {
  buildBench, buildBillboardFrame, buildLampHead, buildPalm, buildPalmFronds, buildStreetLamp,
  buildTrafficLight, buildTreeCanopy, buildTreeTrunk,
} from '../three/geometry'

const dummy = new Object3D()
const tmpColor = new Color()

/** Facade base colours per district — the shader tints from these. */
const PALETTE: Record<number, [number, number, number][]> = {
  [D.DOWNTOWN]: [[0.42, 0.46, 0.55], [0.3, 0.34, 0.42], [0.52, 0.55, 0.6], [0.24, 0.3, 0.4], [0.6, 0.62, 0.66]],
  [D.COMMERCIAL]: [[0.86, 0.62, 0.72], [0.5, 0.78, 0.82], [0.92, 0.78, 0.55], [0.72, 0.56, 0.86], [0.88, 0.86, 0.8]],
  [D.RESIDENTIAL]: [[0.82, 0.66, 0.5], [0.74, 0.5, 0.42], [0.86, 0.8, 0.66], [0.6, 0.62, 0.5], [0.9, 0.72, 0.58]],
  [D.SUBURB]: [[0.9, 0.88, 0.82], [0.82, 0.86, 0.8], [0.94, 0.84, 0.72], [0.78, 0.8, 0.86]],
  [D.INDUSTRIAL]: [[0.45, 0.42, 0.38], [0.55, 0.5, 0.44], [0.38, 0.4, 0.42], [0.6, 0.42, 0.32]],
  [D.BEACH]: [[0.96, 0.9, 0.84], [0.9, 0.95, 0.96], [0.98, 0.86, 0.78], [0.86, 0.94, 0.88]],
  [D.AIRPORT]: [[0.6, 0.62, 0.66], [0.5, 0.53, 0.58]],
  [D.PARK]: [[0.6, 0.62, 0.5]],
}

function Instanced({
  geometry, material, count, setup, castShadow = true, receiveShadow = true,
}: {
  geometry: THREE_GEO
  material: THREE_MAT
  count: number
  setup: (mesh: InstancedMesh) => void
  castShadow?: boolean
  receiveShadow?: boolean
}) {
  const ref = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    if (!ref.current || count === 0) return
    setup(ref.current)
    ref.current.instanceMatrix.needsUpdate = true
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true
    ref.current.frustumCulled = false
  }, [count, setup])
  if (count === 0) return null
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, count]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
    />
  )
}

type THREE_GEO = ConstructorParameters<typeof InstancedMesh>[0]
type THREE_MAT = ConstructorParameters<typeof InstancedMesh>[1]

/** Bucket props by grid cell so we can stream only what is near the player. */
function usePropBuckets(props: Prop[]) {
  return useMemo(() => {
    const buckets: Prop[][] = Array.from({ length: GN * GN }, () => [])
    for (const p of props) {
      const i = Math.floor((p.x + HALF) / CELL)
      const j = Math.floor((p.z + HALF) / CELL)
      if (i < 0 || j < 0 || i >= GN || j >= GN) continue
      buckets[j * GN + i].push(p)
    }
    return buckets
  }, [props])
}

const hiddenMatrix = new Matrix4().makeScale(0, 0, 0)

/**
 * Streams the props within `reach` cells of the player into a fixed-capacity
 * InstancedMesh. Thousands of lamps and trees exist; only a few hundred are ever
 * submitted, and the buffer is only rewritten when the player changes cell.
 */
function NearbyInstanced({
  props, geometry, material, capacity, reach = 2, castShadow = true, receiveShadow = false,
}: {
  props: Prop[]
  geometry: BufferGeometry
  material: Material
  capacity: number
  reach?: number
  castShadow?: boolean
  receiveShadow?: boolean
}) {
  const buckets = usePropBuckets(props)
  const ref = useRef<InstancedMesh>(null)
  const last = useRef({ i: -999, j: -999 })

  useFrame(() => {
    const mesh = ref.current
    if (!mesh) return
    const w = getWorld()
    const ci = Math.floor((w.player.x + HALF) / CELL)
    const cj = Math.floor((w.player.z + HALF) / CELL)
    if (ci === last.current.i && cj === last.current.j) return
    last.current = { i: ci, j: cj }

    let n = 0
    for (let j = cj - reach; j <= cj + reach && n < capacity; j++) {
      if (j < 0 || j >= GN) continue
      for (let i = ci - reach; i <= ci + reach && n < capacity; i++) {
        if (i < 0 || i >= GN) continue
        for (const p of buckets[j * GN + i]) {
          if (n >= capacity) break
          dummy.position.set(p.x, 0, p.z)
          dummy.rotation.set(0, p.rot, 0)
          dummy.scale.setScalar(p.scale)
          dummy.updateMatrix()
          mesh.setMatrixAt(n, dummy.matrix)
          n++
        }
      }
    }
    for (let i = n; i < capacity; i++) mesh.setMatrixAt(i, hiddenMatrix)
    mesh.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, capacity]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled={false}
    />
  )
}

export function CityMeshes() {
  const world = getWorld()
  const city = world.city

  const buildingMat = useMemo(() => createBuildingMaterial(), [])
  const neonMat = useMemo(() => createNeonMaterial(), [])
  const boxGeo = useMemo(() => new BoxGeometry(1, 1, 1), [])
  const planeGeo = useMemo(() => new PlaneGeometry(1, 1), [])

  const metalMat = useMemo(
    () => new MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.6, metalness: 0.7 }),
    [],
  )
  const lampMat = useMemo(
    () => new MeshStandardMaterial({ color: 0xfff0d0, emissive: 0xffc978, emissiveIntensity: 3, roughness: 1 }),
    [],
  )
  const trunkMat = useMemo(() => new MeshStandardMaterial({ color: 0x54402c, roughness: 0.95 }), [])
  const frondMat = useMemo(
    () => new MeshStandardMaterial({ color: 0x2f6b34, roughness: 0.85, side: 2 }),
    [],
  )
  const canopyMat = useMemo(() => new MeshStandardMaterial({ color: 0x2c5c2a, roughness: 0.92, flatShading: true }), [])
  const setupBuildings = useMemo(
    () => (mesh: InstancedMesh) => {
      city.buildings.forEach((b, i) => {
        dummy.position.set(b.x, b.y + b.h / 2, b.z)
        dummy.rotation.set(0, b.rot, 0)
        dummy.scale.set(b.w, b.h, b.d)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
        const pal = PALETTE[b.district] ?? PALETTE[D.RESIDENTIAL]
        const c = pal[Math.floor(b.tint * pal.length) % pal.length]
        const v = 0.86 + ((b.tint * 7.3) % 1) * 0.28
        tmpColor.setRGB(c[0] * v, c[1] * v, c[2] * v)
        mesh.setColorAt(i, tmpColor)
      })
    },
    [city],
  )

  const lampGeo = useMemo(() => buildStreetLamp(), [])
  const lampHeadGeo = useMemo(() => buildLampHead(), [])
  const palmGeo = useMemo(() => buildPalm(), [])
  const palmFrondGeo = useMemo(() => buildPalmFronds(), [])
  const treeTrunkGeo = useMemo(() => buildTreeTrunk(), [])
  const treeCanopyGeo = useMemo(() => buildTreeCanopy(), [])

  const neonPlacements = useMemo(() => {
    // Signs hang on the street-facing side of commercial façades.
    return city.neons.map((n) => {
      const dir = new Vector3(Math.sin(n.rot), 0, Math.cos(n.rot))
      const w = Math.min(9, Math.max(3.2, n.scale * 0.55))
      const h = w * (0.34 + ((n.kind % 3) * 0.16))
      return {
        x: n.x + dir.x * (n.scale * 0.5 + 0.16),
        z: n.z + dir.z * (n.scale * 0.5 + 0.16),
        y: 4.6 + (n.kind % 4) * 1.6,
        rot: n.rot,
        w,
        h,
        hue: (n.kind * 61 + Math.floor(n.x)) % 360,
      }
    })
  }, [city])

  const setupNeons = useMemo(
    () => (mesh: InstancedMesh) => {
      neonPlacements.forEach((n, i) => {
        dummy.position.set(n.x, n.y, n.z)
        dummy.rotation.set(0, n.rot, 0)
        dummy.scale.set(n.w, n.h, 1)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
        tmpColor.setHSL(n.hue / 360, 0.95, 0.6)
        mesh.setColorAt(i, tmpColor)
      })
    },
    [neonPlacements],
  )

  const signalNodes = useMemo(() => city.nodes.filter((n) => n.links.length >= 3), [city])

  const setupSignals = useMemo(
    () => (mesh: InstancedMesh) => {
      signalNodes.forEach((n, i) => {
        dummy.position.set(n.x, 0, n.z)
        dummy.rotation.set(0, n.light * Math.PI * 0.5, 0)
        dummy.scale.setScalar(1)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      })
    },
    [signalNodes],
  )

  const signalHeadRef = useRef<InstancedMesh>(null)
  const signalHeadGeo = useMemo(() => new BoxGeometry(0.26, 0.26, 0.12), [])
  const signalHeadMat = useMemo(
    () => new MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0xffffff, emissiveIntensity: 2.6, roughness: 1 }),
    [],
  )
  const signalTimer = useRef(0)

  useLayoutEffect(() => {
    const mesh = signalHeadRef.current
    if (!mesh) return
    const mat4 = new Matrix4()
    signalNodes.forEach((n, i) => {
      dummy.position.set(n.x + Math.sin(n.light * Math.PI * 0.5) * 2.3, 4.75, n.z + Math.cos(n.light * Math.PI * 0.5) * 2.3)
      dummy.rotation.set(0, n.light * Math.PI * 0.5, 0)
      dummy.scale.setScalar(1)
      dummy.updateMatrix()
      mat4.copy(dummy.matrix)
      mesh.setMatrixAt(i, mat4)
      mesh.setColorAt(i, tmpColor.setRGB(0.1, 1, 0.2))
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.frustumCulled = false
  }, [signalNodes])

  useFrame((_, dt) => {
    // Lamps warm up as the sun goes down.
    lampMat.emissiveIntensity = 0.25 + env.uNight.value * 3.2
    lampMat.needsUpdate = false

    signalTimer.current -= dt
    if (signalTimer.current > 0) return
    signalTimer.current = 0.4
    const mesh = signalHeadRef.current
    if (!mesh) return
    const w = getWorld()
    const phase = ((w.time / 15) | 0) % 2 === 0
    signalNodes.forEach((n, i) => {
      const green = phase === (n.light === 0)
      tmpColor.setRGB(green ? 0.08 : 1, green ? 1 : 0.12, green ? 0.22 : 0.08)
      mesh.setColorAt(i, tmpColor)
    })
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  })

  const benchGeo = useMemo(() => buildBench(), [])
  const benchCount = Math.min(320, city.spawns.length)
  const setupBenches = useMemo(
    () => (mesh: InstancedMesh) => {
      for (let i = 0; i < benchCount; i++) {
        const s = city.spawns[(i * 7) % city.spawns.length]
        dummy.position.set(s.x, 0, s.z + 2.6)
        dummy.rotation.set(0, (i % 4) * Math.PI * 0.5, 0)
        dummy.scale.setScalar(1)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      }
    },
    [city, benchCount],
  )

  const billboardGeo = useMemo(() => buildBillboardFrame(), [])
  const billboards = useMemo(
    () =>
      city.buildings
        .filter((b) => b.h > 26 && b.h < 90 && b.kind !== 5)
        .filter((_, i) => i % 9 === 0)
        .slice(0, 90),
    [city],
  )
  const setupBillboards = useMemo(
    () => (mesh: InstancedMesh) => {
      billboards.forEach((b, i) => {
        dummy.position.set(b.x, b.y + b.h, b.z)
        dummy.rotation.set(0, (i % 4) * Math.PI * 0.5, 0)
        dummy.scale.setScalar(Math.min(1.5, b.w / 14))
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      })
    },
    [billboards],
  )
  const setupBillboardScreens = useMemo(
    () => (mesh: InstancedMesh) => {
      billboards.forEach((b, i) => {
        const s = Math.min(1.5, b.w / 14)
        dummy.position.set(b.x, b.y + b.h + 7.7 * s, b.z)
        dummy.rotation.set(0, (i % 4) * Math.PI * 0.5, 0)
        dummy.scale.set(7.6 * s, 3.2 * s, 1)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
        tmpColor.setHSL(((i * 47) % 360) / 360, 0.9, 0.58)
        mesh.setColorAt(i, tmpColor)
      })
    },
    [billboards],
  )

  return (
    <group>
      <Instanced geometry={boxGeo} material={buildingMat} count={city.buildings.length} setup={setupBuildings} />
      <NearbyInstanced props={city.lamps} geometry={lampGeo} material={metalMat} capacity={440} reach={3} />
      <NearbyInstanced
        props={city.lamps}
        geometry={lampHeadGeo}
        material={lampMat}
        capacity={440}
        reach={3}
        castShadow={false}
      />
      <NearbyInstanced props={city.palms} geometry={palmGeo} material={trunkMat} capacity={220} reach={3} />
      <NearbyInstanced props={city.palms} geometry={palmFrondGeo} material={frondMat} capacity={220} reach={3} />
      <NearbyInstanced props={city.trees} geometry={treeTrunkGeo} material={trunkMat} capacity={420} reach={2} />
      <NearbyInstanced props={city.trees} geometry={treeCanopyGeo} material={canopyMat} capacity={420} reach={2} />
      <Instanced
        geometry={planeGeo}
        material={neonMat}
        count={neonPlacements.length}
        setup={setupNeons}
        castShadow={false}
        receiveShadow={false}
      />
      <Instanced geometry={useMemo(() => buildTrafficLight(), [])} material={metalMat} count={signalNodes.length} setup={setupSignals} />
      <instancedMesh
        ref={signalHeadRef}
        args={[signalHeadGeo, signalHeadMat, Math.max(1, signalNodes.length)]}
        frustumCulled={false}
      />
      <Instanced geometry={benchGeo} material={trunkMat} count={benchCount} setup={setupBenches} />
      <Instanced geometry={billboardGeo} material={metalMat} count={billboards.length} setup={setupBillboards} />
      <Instanced
        geometry={planeGeo}
        material={neonMat}
        count={billboards.length}
        setup={setupBillboardScreens}
        castShadow={false}
        receiveShadow={false}
      />
    </group>
  )
}
