import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runsWithoutCard, TOOL_NAMES } from '../../core/tool-table.ts'
import { offeredTools } from './tool-answers-setup.ts'

test('every tool a session offers has a row in the tool table, and every row is a tool some session offers', async () => {
  assert.deepEqual(await offeredTools(), [...TOOL_NAMES].sort())
})

test('a tool with no row needs a card', () => {
  for (const name of ['new_tool', 'constructor', '__proto__', 'reply ', '']) assert.equal(runsWithoutCard(`mcp__kage__${name}`, {}), false, name)
  assert.equal(runsWithoutCard('reply', {}), false)
})
