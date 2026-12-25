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
  let light = { x: 0, y: 0 }
  const calls: Record<string, (...args: never[]) => unknown> = {
    getProgramParameter: () => true,
    getUniformLocation: (_program: unknown, name: string) => name,
    uniform3f: (name: string, x: number, y: number) => { if (name === 'light') light = { x, y } },
  }
  const gl = new Proxy(calls, { get: (known, key: string) => known[key] ?? (() => ({})) })
  const canvas = { clientWidth: 1425, clientHeight: 900, width: 0, height: 0, getContext: () => gl }
  const wall = new Wall(canvas as unknown as HTMLCanvasElement)
  wall.start()
  let now = 0
  const run = (seconds: number) => { for (const end = now + seconds * 1000; now < end;) frame(now += 16) }
  const dot = () => ({ x: light.x / canvas.width * canvas.clientWidth, y: light.y / canvas.height * canvas.clientHeight })
  return { wall, run, dot }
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
