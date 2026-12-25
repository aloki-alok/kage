import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joined, listener } from '../turns.ts'

const frame = (level: number) => new Int16Array(960).fill(Math.round(level * 32767))

function run(levels: [number, number][], overKage = false) {
  const events: string[] = []
  const ears = listener({ onStart: () => events.push('start'), onEnd: f => events.push(`end ${f.length}`) })
  for (const [level, times] of levels) for (let i = 0; i < times; i++) ears.push(frame(level), overKage)
  return events
}

test('speech starts a turn and 0.42 seconds of quiet ends it, keeping the moment before the first word', () => {
  assert.deepEqual(run([[0.002, 20], [0.1, 20], [0.002, 6]]), ['start'])
  const [start, end] = run([[0.002, 20], [0.1, 20], [0.002, 7]])
  assert.equal(start, 'start')
  assert.ok(Number(end!.slice(4)) >= 31)
})

test('a pause between words does not end the turn', () => {
  assert.deepEqual(run([[0.002, 20], [0.1, 10], [0.002, 6], [0.1, 10]]), ['start'])
})

test('a click, silence and a steady fan never start a turn', () => {
  assert.deepEqual(run([[0.002, 50], [0.3, 2], [0.002, 50]]), [])
  assert.deepEqual(run([[0.01, 400]]), [])
})

test('cutting in over Kage takes louder, longer speech than starting in silence', () => {
  assert.deepEqual(run([[0.002, 20], [0.02, 10]]), ['start'])
  assert.deepEqual(run([[0.002, 20], [0.02, 10]], true), [])
  assert.deepEqual(run([[0.002, 20], [0.1, 4], [0.002, 5]], true), [])
  assert.deepEqual(run([[0.002, 20], [0.1, 5]], true), ['start'])
})

test('a turn that never goes quiet still ends', () => {
  const talking = Array.from({ length: 199 }, () => [[0.2, 4], [0.05, 1]] as [number, number][]).flat();
  assert.deepEqual(run([[0.002, 5], ...talking]), ['start', 'end 1000'])
})

test('steady noise that begins mid-talk opens at most one short turn, then speech over it is still heard', () => {
  assert.deepEqual(run([[0.002, 20], [0.03, 2000]]).map(e => e.split(' ')[0]), ['start', 'end'])
  assert.deepEqual(run([[0.002, 20], [0.03, 2000], [0.3, 5]]).at(-1), 'start')
})

test('a loud sound that is not a voice never starts a turn', () => {
  const events: string[] = [], ears = listener({ onStart: () => events.push('start'), onEnd: () => events.push('end') })
  for (let i = 0; i < 20; i++) ears.push(frame(0.2), false, 0.3)
  assert.deepEqual(events, [])
  for (let i = 0; i < 3; i++) ears.push(frame(0.2), false, 0.95)
  assert.deepEqual(events, ['start'])
})

test('a short word starts a turn although its first loud moment does not sound like a voice yet', () => {
  const heard = (likes: number[], overKage = false) => {
    const events: string[] = [], ears = listener({ onStart: () => events.push('start'), onEnd: f => events.push(`end ${f.length}`) })
    for (let i = 0; i < 30; i++) ears.push(frame(0.002), overKage, 0)
    for (const like of likes) ears.push(frame(0.2), overKage, like)
    for (let i = 0; i < 7; i++) ears.push(frame(0.002), overKage, 0)
    return events
  }
  assert.deepEqual(heard([0.1, 0.6, 0.6]).map(e => e.split(' ')[0]), ['start', 'end'])
  assert.deepEqual(heard([0.6, 0.6]).map(e => e.split(' ')[0]), ['start', 'end'])
  assert.deepEqual(heard([0.1, 0.6, 0.1, 0.1]), [])
  const twice: string[] = [], ears = listener({ onStart: () => twice.push('start'), onEnd() {} })
  for (const [level, like] of [[0.2, 0.6], [0.002, 0], [0.2, 0.6], [0.2, 0.1]] as const) ears.push(frame(level), false, like)
  assert.deepEqual(twice, [])
  assert.deepEqual(heard([0.1, 0.1, 0.1, 0.6, 0.6], true).map(e => e.split(' ')[0]), ['start', 'end'])
  assert.deepEqual(heard([0.9, 0.9, 0.9, 0.9], true), [])
})

test('a soft opening is kept, up to a second before the voice is sure', () => {
  let clip: Int16Array[] = []
  const ears = listener({ onStart() {}, onEnd: f => { clip = f } })
  for (let i = 0; i < 40; i++) ears.push(frame(0.002), false, 0)
  for (let i = 0; i < 16; i++) ears.push(frame(0.008), false, 0.2)
  for (let i = 0; i < 5; i++) ears.push(frame(0.2), false, 0.9)
  for (let i = 0; i < 7; i++) ears.push(frame(0.002), false, 0)
  assert.equal(clip.filter(f => f[0] === frame(0.008)[0]).length, 16)
})

test('what is heard while Kage speaks stays out of the words that follow', () => {
  let clip: Int16Array[] = []
  const ears = listener({ onStart() {}, onEnd: f => { clip = f } })
  for (let i = 0; i < 40; i++) ears.push(frame(0.002), false, 0)
  for (let i = 0; i < 40; i++) ears.push(frame(0.005), true, 0.9)
  for (let i = 0; i < 3; i++) ears.push(frame(0.002), false, 0)
  for (let i = 0; i < 5; i++) ears.push(frame(0.2), false, 0.9)
  for (let i = 0; i < 7; i++) ears.push(frame(0.002), false, 0)
  assert.ok(clip.filter(f => f[0] === frame(0.005)[0]).length <= 6)
})

test('a turn never repeats sound from the one before it', () => {
  const clips: Int16Array[][] = [], ears = listener({ onStart() {}, onEnd: f => { clips.push(f) } })
  for (const level of [0.2, 0.3]) {
    for (let i = 0; i < 5; i++) ears.push(frame(level), false, 0.9)
    for (let i = 0; i < 7; i++) ears.push(frame(0.002), false, 0)
  }
  assert.equal(clips.length, 2)
  assert.ok(clips[1]!.every(f => f[0] !== frame(0.2)[0]))
})

test('a turn ends when the voice stops, even with loud typing still going', () => {
  const events: string[] = [], ears = listener({ onStart: () => events.push('start'), onEnd: () => events.push('end') })
  for (let i = 0; i < 20; i++) ears.push(frame(0.2), false, 0.95)
  for (let i = 0; i < 7; i++) ears.push(frame(i % 2 ? 0.2 : 0.1), false, 0.05)
  assert.deepEqual(events, ['start', 'end'])
})

test('frames join in order', () => {
  assert.deepEqual([...joined([new Int16Array([1, 2]), new Int16Array([3])])], [1, 2, 3])
})

test('a turn says which part of it is speech: from the first loud frame to the last, without the room around it', () => {
  const heard: { frames: Int16Array[]; spoken: string }[] = []
  const ears = listener({ onStart: () => {}, onEnd: (frames, spoken) => heard.push({ frames, spoken }) })
  for (const [level, times] of [[0.002, 30], [0.1, 10], [0.002, 3], [0.1, 5], [0.002, 7]] as const) for (let i = 0; i < times; i++) ears.push(frame(level), false)
  const [turn] = heard, [from, to] = turn!.spoken.split('-').map(Number)
  assert.equal((to! - from!) / 960, 18)
  assert.deepEqual([...joined(turn!.frames).slice(from, from! + 2)], [3277, 3277])
  assert.ok(joined(turn!.frames)[from! - 1]! < 100)
})

test('noise that was already loud before the first word never cuts words out of the part to judge', () => {
  for (const noisy of [18, 26, 30, 60]) {
    const heard: { frames: Int16Array[]; spoken: string }[] = []
    const ears = listener({ onStart: () => {}, onEnd: (frames, spoken) => heard.push({ frames, spoken }) })
    for (const [voice, level, times] of [[0.1, 0.002, 5], [0.1, 0.1, noisy], [0.9, 0.2, 9], [0.1, 0.002, 7]] as const) for (let i = 0; i < times; i++) ears.push(frame(level), false, voice)
    const [from, to] = heard[0]!.spoken.split('-').map(Number), judged = joined(heard[0]!.frames).slice(from, to)
    assert.equal(judged.filter(v => v > 6000).length, 9 * 960, `${noisy} noisy frames`)
  }
})
