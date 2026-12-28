import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { offeredTools, toolAnswers } from './tool-answers-setup.ts'

type Recorded = { words: Record<string, string>; groups: { tools: string[]; answers: Record<string, string[]> }[] }
const { words, groups } = JSON.parse(readFileSync(new URL('./tool-answers.json', import.meta.url), 'utf8')) as Recorded
const inFull = (cell: string) => cell.replace(/\{([^}]+)\}/g, (_, k: string) => words[k]!)

test('each tool is offered, refused or put on a card as recorded, for every kind of sender and run', async () => {
  const now = await toolAnswers(groups.flatMap(g => g.tools))
  const wrong = groups.flatMap(g => g.tools.flatMap(tool => Object.entries(g.answers).flatMap(([cell, runs]) =>
    runs.filter(run => now[tool]![run] !== inFull(cell)).map(run => ({ tool, run, recorded: inFull(cell), now: now[tool]![run] })))))
  assert.deepEqual(wrong, [], 'who may use a tool changed. If that is meant, change its row in tool-answers.json too')
  assert.deepEqual(groups.filter(g => Object.values(g.answers).flat().length !== Object.keys(now[g.tools[0]!]!).length).map(g => g.tools), [], 'a run is missing from the recording')
})

test('every tool a session offers is in the recording', async () => {
  const recorded = new Set(groups.flatMap(g => g.tools.map(label => label.split(' ')[0])))
  assert.deepEqual((await offeredTools()).filter(t => !recorded.has(`mcp__kage__${t}`)), [], 'say who may use the new tool in tool-answers.json')
})
