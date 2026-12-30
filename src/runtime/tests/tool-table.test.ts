import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownerOnlyTool } from '../../core/guards.ts'
import { ruleOf, runsWithoutCard, TOOL_NAMES } from '../../core/tool-table.ts'
import { offeredTools } from './tool-answers-setup.ts'

test('every tool a session offers has a row in the tool table, and every row is a tool some session offers', async () => {
  assert.deepEqual(await offeredTools(), [...TOOL_NAMES].sort())
})

test('a tool with no row needs a card', () => {
  for (const name of ['new_tool', 'constructor', '__proto__', 'reply ', '']) assert.equal(runsWithoutCard(`mcp__kage__${name}`, {}), false, name)
  assert.equal(runsWithoutCard('reply', {}), false)
})

test('a tool the owner-only rule closes by its name says so in its row', () => {
  assert.deepEqual(TOOL_NAMES.filter(t => ownerOnlyTool(`mcp__kage__${t}`)), TOOL_NAMES.filter(t => ruleOf(t)!.ownerOnly))
})

test('a new browser, screen, mail or calendar tool is the owner\'s before anyone writes its row', () => {
  for (const t of ['browser_new', 'computer_new', 'gmail_new', 'calendar_upcoming_new']) {
    assert.equal(ruleOf(t), undefined, t)
    assert.equal(ownerOnlyTool(`mcp__kage__${t}`), true, t)
  }
})
