/** Keyboard, mouse and gamepad aggregation with a stable action map. */

export interface InputState {
  forward: number
  right: number
  jump: boolean
  sprint: boolean
  crouch: boolean
  fire: boolean
  firePressed: boolean
  aim: boolean
  reload: boolean
  interact: boolean
  handbrake: boolean
  horn: boolean
  lookX: number
  lookY: number
  wheelDelta: number
  camToggle: boolean
}

const codes = new Set<string>()
let pressedThisFrame = new Set<string>()
let pendingPresses = new Set<string>()

export const input: InputState = {
  forward: 0, right: 0, jump: false, sprint: false, crouch: false, fire: false,
  firePressed: false, aim: false, reload: false, interact: false, handbrake: false,
  horn: false, lookX: 0, lookY: 0, wheelDelta: 0, camToggle: false,
}

let mouseDown = 0
let mouseClicked = false
let pointerLocked = false
let accumX = 0
let accumY = 0
let wheel = 0
let sensitivity = 1
let invertY = false

export const setSensitivity = (s: number, invert: boolean) => {
  sensitivity = s
  invertY = invert
}

export const isPointerLocked = () => pointerLocked

type Listener = (code: string) => void
const listeners: Listener[] = []
export function onKey(fn: Listener) {
  listeners.push(fn)
  return () => {
    const i = listeners.indexOf(fn)
    if (i >= 0) listeners.splice(i, 1)
  }
}

export function keyDown(code: string) {
  return codes.has(code)
}
export function keyPressed(code: string) {
  return pressedThisFrame.has(code)
}

function onKeyDown(e: KeyboardEvent) {
  if (e.repeat) {
    // Still swallow browser shortcuts we own while held.
    if (OWNED.has(e.code)) e.preventDefault()
    return
  }
  codes.add(e.code)
  pendingPresses.add(e.code)
  for (const l of listeners) l(e.code)
  if (OWNED.has(e.code)) e.preventDefault()
}

const OWNED = new Set([
  'Space', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'KeyR', 'KeyF', 'KeyE', 'KeyQ', 'KeyH', 'KeyC', 'KeyV', 'ShiftLeft', 'ControlLeft',
])

function onKeyUp(e: KeyboardEvent) {
  codes.delete(e.code)
}

function onMouseDown(e: MouseEvent) {
  mouseDown |= 1 << e.button
  if (e.button === 0) mouseClicked = true
}
function onMouseUp(e: MouseEvent) {
  mouseDown &= ~(1 << e.button)
}
function onMouseMove(e: MouseEvent) {
  if (!pointerLocked) return
  accumX += e.movementX
  accumY += e.movementY
}
function onWheel(e: WheelEvent) {
  wheel += Math.sign(e.deltaY)
}
function onPointerLockChange() {
  pointerLocked = document.pointerLockElement !== null
  if (!pointerLocked) {
    codes.clear()
    mouseDown = 0
  }
}
function onBlur() {
  codes.clear()
  mouseDown = 0
}

export function attachInput(target: HTMLElement) {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  target.addEventListener('mousedown', onMouseDown)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('wheel', onWheel, { passive: true })
  document.addEventListener('pointerlockchange', onPointerLockChange)
  target.addEventListener('contextmenu', (e) => e.preventDefault())
  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
    target.removeEventListener('mousedown', onMouseDown)
    window.removeEventListener('mouseup', onMouseUp)
    window.removeEventListener('mousemove', onMouseMove)
    window.removeEventListener('wheel', onWheel)
    document.removeEventListener('pointerlockchange', onPointerLockChange)
  }
}

export function requestPointerLock(el: HTMLElement) {
  if (document.pointerLockElement !== el) el.requestPointerLock?.()
}

export function exitPointerLock() {
  if (document.pointerLockElement) document.exitPointerLock?.()
}

function padAxis(v: number, dead = 0.18) {
  return Math.abs(v) < dead ? 0 : (v - Math.sign(v) * dead) / (1 - dead)
}

/** Collapse raw device state into the action map; call once per frame. */
export function pollInput() {
  // Swap the accumulator so presses raised between frames survive exactly one frame.
  pressedThisFrame = pendingPresses
  pendingPresses = new Set<string>()
  const pad = navigator.getGamepads?.().find((p) => p && p.connected) ?? null

  let fwd = (keyDown('KeyW') || keyDown('ArrowUp') ? 1 : 0) - (keyDown('KeyS') || keyDown('ArrowDown') ? 1 : 0)
  let rgt = (keyDown('KeyD') || keyDown('ArrowRight') ? 1 : 0) - (keyDown('KeyA') || keyDown('ArrowLeft') ? 1 : 0)

  let lookX = accumX * 0.0022 * sensitivity
  let lookY = accumY * 0.0022 * sensitivity * (invertY ? -1 : 1)
  accumX = 0
  accumY = 0

  let fire = (mouseDown & 1) !== 0
  let aim = (mouseDown & 2) !== 0
  let jump = keyDown('Space')
  let sprint = keyDown('ShiftLeft') || keyDown('ShiftRight')

  if (pad) {
    fwd += -padAxis(pad.axes[1] ?? 0)
    rgt += padAxis(pad.axes[0] ?? 0)
    lookX += padAxis(pad.axes[2] ?? 0) * 0.055 * sensitivity
    lookY += padAxis(pad.axes[3] ?? 0) * 0.045 * sensitivity * (invertY ? -1 : 1)
    fire = fire || (pad.buttons[7]?.value ?? 0) > 0.35
    aim = aim || (pad.buttons[6]?.value ?? 0) > 0.35
    jump = jump || (pad.buttons[0]?.pressed ?? false)
    sprint = sprint || (pad.buttons[10]?.pressed ?? false)
  }

  input.forward = Math.max(-1, Math.min(1, fwd))
  input.right = Math.max(-1, Math.min(1, rgt))
  input.lookX = lookX
  input.lookY = lookY
  input.fire = fire
  input.firePressed = mouseClicked || (pad?.buttons[7]?.pressed ?? false)
  input.aim = aim
  input.jump = jump
  input.sprint = sprint
  input.crouch = keyDown('ControlLeft') || keyDown('KeyC')
  input.reload = keyDown('KeyR')
  input.interact = keyDown('KeyF') || (pad?.buttons[2]?.pressed ?? false)
  input.handbrake = keyDown('Space') || (pad?.buttons[1]?.pressed ?? false)
  input.horn = keyDown('KeyH')
  input.wheelDelta = wheel

  mouseClicked = false
  wheel = 0
}
