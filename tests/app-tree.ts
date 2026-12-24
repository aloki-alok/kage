import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = new URL('..', import.meta.url).pathname

export function appTree(): string {
  const tree = mkdtempSync(join(tmpdir(), 'kg-tree-'))
  for (const part of ['src', 'service.sh', 'setup.sh', 'package.json']) cpSync(join(REPO, part), join(tree, part), { recursive: true })
  symlinkSync(join(REPO, 'node_modules'), join(tree, 'node_modules'))
  mkdirSync(join(tree, 'app', 'dist'), { recursive: true })
  writeFileSync(join(tree, 'app', 'dist', 'index.html'), '<title>Kage</title>')
  return tree
}
