import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Wall } from '../wall.ts'

let frame: (now: number) => void = () => {}
Object.assign(globalThis, {
  innerWidth: 1440,
  innerHeight: 900,
  scrollY: 0,
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: (tick: (now: number) => void) => { frame = tick; return 1 },
  cancelAnimationFrame: () => {},
  document: {
    createElement: () => ({ getContext: () => ({}) }),
    documentElement: { scrollHeight: 4000 },
    querySelectorAll: () => [],
  },
})

function shownWall() {
  let light = { x: 0, y: 0 }, sun = 1
  const calls: Record<string, (...args: never[]) => unknown> = {
    getProgramParameter: () => true,
    getUniformLocation: (_program: unknown, name: string) => name,
    uniform3f: (name: string, x: number, y: number) => { if (name === 'light') light = { x, y } },
    uniform1f: (name: string, value: number) => { if (name === 'sun') sun = value },
  }
  const gl = new Proxy(calls, { get: (known, key: string) => known[key] ?? (() => ({})) })
  const canvas = { clientWidth: 1425, clientHeight: 900, width: 0, height: 0, getContext: () => gl }
  const wall = new Wall(canvas as unknown as HTMLCanvasElement)
  wall.start()
  let now = 0
  const run = (seconds: number) => { for (const end = now + seconds * 1000; now < end;) frame(now += 16) }
  const dot = () => ({ x: light.x / canvas.width * canvas.clientWidth, y: light.y / canvas.height * canvas.clientHeight })
  return { wall, run, dot, sun: () => sun }
}

test('the dot settles on the pointer, wherever the pointer stops', () => {
  const { wall, run, dot } = shownWall()
  run(4)
  for (const [x, y] of [[86, 90], [720, 450], [1354, 810]] as const) {
    wall.point({ x: x / 1425, y: y / 900 })
    run(4)
    const off = Math.hypot(dot().x - x, dot().y - y)
    assert.ok(off <= 1, `pointer ${x},${y} but the dot is ${off.toFixed(1)} px away`)
  }
})

test('the dot keeps up with a moving pointer', () => {
  const { wall, run, dot } = shownWall()
  run(4)
  wall.point({ x: 200 / 1425, y: 0.5 })
  run(2)
  let x = 200
  for (let step = 0; step < 60; step++) {
    x += 16
    wall.point({ x: x / 1425, y: 0.5 })
    run(0.016)
  }
  const behind = x - dot().x
  assert.ok(behind <= 45, `${behind.toFixed(0)} px behind a pointer moving 1000 px a second`)
})

test('the sun shrinks to a dot under the pointer, so text there stays readable, and grows back after', () => {
  const { wall, run, sun } = shownWall()
  run(4)
  assert.ok(sun() > 0.99, `at rest the sun is ${sun()}`)
  wall.point({ x: 0.3, y: 0.4 })
  run(2)
  assert.ok(sun() < 0.35, `under the pointer the sun is ${sun()}`)
  wall.point(undefined)
  run(4)
  assert.ok(sun() > 0.99, `after the pointer leaves the sun is ${sun()}`)
})
