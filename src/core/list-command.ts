const LISTS = new Set(['ls', 'cat', 'grep', 'rg', 'find', 'wc', 'head', 'tail', 'du', 'tree', 'stat', 'sort', 'uniq', 'cut', 'echo'])
const RUNS_MORE = /^-(?:delete|exec|ok|fls|fprint|-pre|-comp|-hostname-bin)/
const PRINTS_LINES = /^\d+(?:,\d+)?p$/
const QUIET = String.raw`(?:[12&]?>\s?\/dev\/null|2>&1)(?=[\s;|&]|$)`
const BETWEEN = String.raw`&&|\|\||[;|\n]`
const QUOTED = String.raw`'[^']*'|"(?:[^"\\$\x60]|\\[^\n]|\$(?=["| ]))*"`
const WORD = String.raw`(?!#)(?:[^\s'"\\$\x60;&|<>(){}]|${QUOTED})+`
const PIECE = new RegExp(String.raw`[ \t]+|(?<quiet>${QUIET})|(?<between>${BETWEEN})|(?<word>${WORD})`, 'y')

const plain = (word: string) => word.replace(new RegExp(QUOTED, 'g'), q => q.slice(1, -1))
const stepsOut = (word: string) => /^~(?!\/|$)/.test(word) || plain(word).split('/').includes('..')
  || word.replace(new RegExp(QUOTED, 'g'), q => q.slice(1, -1).replace(/[*?[]/g, '_')).split('/').some(part => /^\..*[*?[]/.test(part))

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
  return LISTS.has(name) && !args.some(a => RUNS_MORE.test(a))
}

export const onlyLists = (line: string) => commandsIn(line)?.every(lists) ?? false
