import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import { getWorld } from '../game/world/runtime'
import { WARMUP_FRAMES, clearWarmupScene, stageWarmupScene } from '../game/warmup'
import { useGame } from '../game/state'

/**
 * Drives the shader warm-up: stage one of everything, let it render for real,
 * sweep up with a compile pass, then clear.
 *
 * The other half of keeping programs stable is never toggling a light's
 * `visible` flag at runtime — three bakes the light counts into every program's
 * cache key, so hiding one recompiles the entire scene. See `Lighting`.
 */
export function Warmup() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const [phase, setPhase] = useState<'idle' | 'rendering' | 'done'>('idle')
  const frames = useRef(0)

  useEffect(() => {
    if (phase !== 'idle') return
    stageWarmupScene(getWorld())
    setPhase('rendering')
  }, [phase])

  useFrame(() => {
    if (phase !== 'rendering') return
    frames.current++
    if (frames.current < WARMUP_FRAMES) return

    try {
      gl.compile(scene, camera)
    } catch {
      // A failed warm-up costs a stall later, never correctness.
    }
    clearWarmupScene(getWorld())
    setPhase('done')
    useGame.setState({ shadersReady: true })
    if (new URLSearchParams(location.search).has('capture')) {
      ;(window as unknown as { __nhGl: unknown }).__nhGl = gl
    }
  })

  return null
}
