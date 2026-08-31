import { Color, type InstancedMesh } from 'three'

const WHITE = new Color(1, 1, 1)

/**
 * Allocate an InstancedMesh's colour buffer before its first draw.
 *
 * Three picks the shader variant from whether `instanceColor` is null, so a mesh
 * that only gains colours inside the first useFrame compiles once without them
 * and again with them — a stall on the first frame something appears. Priming at
 * mount means the warm-up pass compiles the variant we actually use.
 */
export function primeInstanceColors(mesh: InstancedMesh | null) {
  if (!mesh || mesh.instanceColor) return
  for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, WHITE)
  const colors = mesh.instanceColor as { needsUpdate: boolean } | null
  if (colors) colors.needsUpdate = true
}

/** Upload only the instances actually in use this frame. */
export function uploadInstances(mesh: InstancedMesh | null, used: number) {
  if (!mesh) return
  const matrix = mesh.instanceMatrix
  matrix.clearUpdateRanges()
  if (used > 0) matrix.addUpdateRange(0, used * 16)
  matrix.needsUpdate = used > 0
  const colors = mesh.instanceColor
  if (colors) {
    colors.clearUpdateRanges()
    if (used > 0) colors.addUpdateRange(0, used * 3)
    colors.needsUpdate = used > 0
  }
}
