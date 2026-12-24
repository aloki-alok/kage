import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cornerByKey, cornerFor, isCorner, landing } from '../float-snap.ts'

const page = { width: 1000, height: 800 }

test('a panel let go without speed lands in the nearest corner', () => {
  assert.equal(cornerFor({ x: 900, y: 700 }, { x: 0, y: 0 }, page), 'bottom-right')
  assert.equal(cornerFor({ x: 100, y: 90 }, { x: 0, y: 0 }, page), 'top-left')
})

test('a flick carries the panel past the middle, a slow push does not', () => {
  assert.equal(cornerFor({ x: 900, y: 700 }, { x: -2, y: 0 }, page), 'bottom-left')
  assert.equal(cornerFor({ x: 900, y: 700 }, { x: -0.1, y: 0 }, page), 'bottom-right')
})

test('landing goes further the faster it was thrown, both ways', () => {
  assert.equal(landing(0), 0)
  assert.ok(landing(2) > landing(1))
  assert.equal(landing(-1), -landing(1))
})

test('only a real corner is taken from storage', () => {
  assert.equal(isCorner('top-left'), true)
  assert.equal(isCorner('middle'), false)
  assert.equal(isCorner(undefined), false)
})

test('arrow keys move the panel one corner over, and other keys leave it', () => {
  assert.equal(cornerByKey('bottom-right', 'ArrowUp'), 'top-right')
  assert.equal(cornerByKey('top-right', 'ArrowLeft'), 'top-left')
  assert.equal(cornerByKey('top-left', 'ArrowUp'), 'top-left')
  assert.equal(cornerByKey('top-left', 'Enter'), undefined)
})
