/**
 * One place for the heading convention, because getting it wrong is invisible
 * until someone strafes the wrong way.
 *
 * The world is Y-up and right-handed, matching three.js. A heading of 0 faces
 * +Z. So:
 *
 *   forward(h) = ( sin h,  cos h)
 *   right(h)   = cross(forward, up) = (-cos h,  sin h)
 *
 * Note the sign: facing +Z, world **-X** is on your right, not +X. Turning to
 * the right therefore *decreases* the heading.
 */

export const forwardX = (h: number) => Math.sin(h)
export const forwardZ = (h: number) => Math.cos(h)

export const rightX = (h: number) => -Math.cos(h)
export const rightZ = (h: number) => Math.sin(h)

/** Signed yaw delta that turns `from` toward `to` by the shortest way. */
export function angleDelta(to: number, from: number) {
  let d = to - from
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/**
 * Steering input (+1 = right) as a heading rate.
 *
 * Turning right decreases the heading, so a positive steer produces a negative
 * yaw rate. Every vehicle model routes its turning through this.
 */
export const steerToYawRate = (steer: number) => -steer

/** Heading change needed to face a target, expressed as a steering input. */
export const headingErrorToSteer = (error: number) => -error
