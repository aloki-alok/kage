import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EDGE, cornerShift, heldInside, placeFrom, placeOf, stepByKey } from '../float-place.ts'

const page = { width: 1000, height: 800 }
const boxAt = (left: number, top: number, width = 108, height = 44) => ({ left, top, right: left + width, bottom: top + height })

test('the panel stays exactly where it was let go, measured from its nearest corner', () => {
  assert.deepEqual(placeOf(boxAt(200, 150), page), { corner: 'top-left', x: 200, y: 150 })
  assert.deepEqual(placeOf(boxAt(700, 500), page), { corner: 'bottom-right', x: 192, y: 256 })
})

test('a drag follows the cursor inside the window and stops short of every edge', () => {
  const box = boxAt(400, 300)
  assert.deepEqual(heldInside(box, { x: -120, y: 90 }, page), { x: -120, y: 90 })
  assert.deepEqual(heldInside(box, { x: -900, y: -900 }, page), { x: EDGE - 400, y: EDGE - 300 })
  assert.deepEqual(heldInside(box, { x: 900, y: 900 }, page), { x: 1000 - EDGE - 508, y: 800 - EDGE - 344 })
})

test('a window smaller than the panel keeps its top left in reach', () => {
  assert.deepEqual(heldInside(boxAt(50, 50, 364, 138), { x: 0, y: 0 }, { width: 300, height: 100 }), { x: EDGE - 50, y: EDGE - 50 })
})

test('a saved place comes back, and anything else is ignored', () => {
  const place = { corner: 'top-right', x: 40, y: 90 }
  assert.deepEqual(placeFrom(JSON.stringify(place)), place)
  for (const bad of [undefined, '', 'top-left', '{}', '{bad', '{"corner":"middle","x":1,"y":2}', '{"corner":"top-left","x":"1","y":2}', '{"corner":"top-left","x":null,"y":2}']) assert.equal(placeFrom(bad), undefined)
})

test('arrow keys step the panel, other keys leave it', () => {
  const ways = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].map(key => { const by = stepByKey(key); return by && [Math.sign(by.x), Math.sign(by.y)] })
  assert.deepEqual(ways, [[0, -1], [0, 1], [-1, 0], [1, 0]])
  assert.equal(stepByKey('Enter'), undefined)
})

test('a panel that changes size stays put at its own corner', () => {
  const full = { left: 620, right: 984, top: 660, bottom: 784 }, mini = { left: 864, right: 984, top: 740, bottom: 784 }
  assert.deepEqual(cornerShift('bottom-right', full, mini), { x: 0, y: 0 })
  assert.deepEqual(cornerShift('top-left', full, mini), { x: -244, y: -80 })
})
