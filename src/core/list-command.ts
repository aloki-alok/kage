const NOTHING = /(?!)/
const WRITES_OR_RUNS: Record<string, RegExp> = {
  ls: NOTHING, cat: NOTHING, grep: NOTHING, head: NOTHING, tail: NOTHING, stat: NOTHING, cut: NOTHING, echo: NOTHING,
  rg: /^--(?:pre|hostname-bin)/,
  find: /^-(?:delete|exec|ok|fls|fprint|rm|files0-from)/,
  sort: /^-(?:-(?:co|fil|o)|[^-]*o)/,
  tree: /^-(?:-output|[^-]*o)/,
  wc: /^--f/, du: /^--f/,
}
const PRINTS_LINES = /^\d+(?:,\d+)?p$/
const QUIET = String.raw`(?:[12&]?>\s?\/dev\/null|2>&1)(?=[\s;|&]|$)`
const BETWEEN = String.raw`&&|\|\||[;|\n]`
const QUOTED = String.raw`'[^']*'|"(?:[^"\\$\x60]|\\[^\n]|\$(?=["| ]))*"`
const WORD = String.raw`(?!#)(?:[^\s'"\\$\x60;&|<>(){}]|${QUOTED})+`
const PIECE = new RegExp(String.raw`[ \t]+|(?<quiet>${QUIET})|(?<between>${BETWEEN})|(?<word>${WORD})`, 'y')

export const MAY_MATCH_PARENT = /(?:^|\/)\.\.?[*?[]/

const plain = (word: string) => word.replace(new RegExp(QUOTED, 'g'), q => q.slice(1, -1))
const stepsOut = (word: string) => /^~(?!\/|$)/.test(word) || plain(word).split('/').includes('..')
  || MAY_MATCH_PARENT.test(word.replace(new RegExp(QUOTED, 'g'), q => q.slice(1, -1).replace(/[*?[]/g, '_')))

function commandsIn(line: string): string[][] | undefined {
  const commands: string[][] = [[]]
  for (let at = 0; at < line.length; at = PIECE.lastIndex) {
    PIECE.lastIndex = at
    const piece = PIECE.exec(line)?.groups
    if (!piece) return undefined
    if (piece.between) commands.push([])
    if (piece.word) commands.at(-1)!.push(piece.word)
  }
  return commands.filter(words => words.length)
}

function lists([name = '', ...rest]: string[]): boolean {
  const args = rest.map(plain)
  if (rest.some(stepsOut)) return false
  if (name === 'sed') return args[0] === '-n' && PRINTS_LINES.test(args[1] ?? '') && !args.slice(2).some(a => a.startsWith('-'))
  if (name === 'uniq') return args.filter(a => a === '-' || !a.startsWith('-')).length < 2
  return Object.hasOwn(WRITES_OR_RUNS, name) && !args.some(a => WRITES_OR_RUNS[name]!.test(a))
}

export const onlyLists = (line: string) => commandsIn(line)?.every(lists) ?? false
