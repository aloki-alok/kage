import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { wordingProblems } from '../src/core/skill-lessons.ts'

const ROOT = new URL('../', import.meta.url)
const dirs = ['skills', 'agent-skills'].flatMap(at => readdirSync(new URL(`${at}/`, ROOT), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => `${at}/${d.name}`))

test('the plugin ships skills, each named like its folder and each with a description', () => {
  assert.ok(dirs.length >= 4)
  for (const d of dirs) {
    const t = readFileSync(new URL(`${d}/SKILL.md`, ROOT), 'utf8')
    assert.match(t, new RegExp(`^---\\nname: ${d.split('/')[1]}\\ndescription: .{40,}\\n---\\n`), d)
  }
})
test('a shipped skill holds no name, id, date, quote, email or path', () => {
  for (const d of dirs) assert.deepEqual(wordingProblems(readFileSync(new URL(`${d}/SKILL.md`, ROOT), 'utf8'), []), [], d)
})
