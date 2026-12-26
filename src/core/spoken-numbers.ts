const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const SCALES: [number, string][] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [100, 'hundred']]
const INDIAN: [number, string][] = [[1e7, 'crore'], [1e5, 'lakh'], [1e3, 'thousand'], [100, 'hundred']]
const ORDINALS: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
const MONEY: Record<string, [string, string, string, string]> = { '$': ['dollar', 'dollars', 'cent', 'cents'], '€': ['euro', 'euros', 'cent', 'cents'], '£': ['pound', 'pounds', 'penny', 'pence'], '₹': ['rupee', 'rupees', 'paisa', 'paise'] }
const SHORT: Record<string, string> = { k: 'thousand', grand: 'thousand', m: 'million', mn: 'million', b: 'billion', bn: 'billion', l: 'lakh', cr: 'crore', ...Object.fromEntries(['hundred', 'thousand', 'million', 'billion', 'trillion', 'lakh', 'crore'].flatMap(w => [[w, w], [`${w}s`, w]])) }
const SCALE = Object.keys(SHORT).join('|')
const LONGEST_NUMBER = 9
const COUNT = String.raw`(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}|\d+)`
const AMOUNT = String.raw`${COUNT}(?:\.\d+)?`
const shape = (pattern: string) => new RegExp(`^${pattern}$`, 'iu')

const digits = (text: string) => [...text].map(d => ONES[Number(d)]).join(' ')

function words(n: number, scales = SCALES): string {
  if (n < 20) return ONES[n]!
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : '')
  const [size, name] = scales.find(([s]) => n >= s)!, rest = n % size
  return `${words(Math.floor(n / size), scales)} ${name}${rest ? ` ${words(rest, scales)}` : ''}`
}

function whole(text: string): string {
  const plain = text.replaceAll(',', '')
  if (!text.includes(',') && (plain.length > LONGEST_NUMBER || /^0\d/.test(plain))) return digits(plain)
  return words(Number(plain), /\d,\d\d,/.test(text) ? INDIAN : SCALES)
}

function decimal(text: string): string {
  const [head, ...parts] = text.split('.')
  return [whole(head!), ...parts.map(p => parts.length > 1 ? whole(p) : digits(p))].join(' point ')
}

function money(land: string, sign: string, amount: string, short?: string): string {
  const [one, many, cent, cents] = MONEY[sign]!, [head, part] = amount.split('.'), of = land ? `${land.toUpperCase()} ` : ''
  if (short) return `${decimal(amount)} ${SHORT[short.toLowerCase()]} ${of}${many}`
  if (part?.length !== 2) return `${decimal(amount)} ${of}${amount === '1' ? one : many}`
  const small = Number(part), big = `${whole(head!)} ${of}${head === '1' ? one : many}`, change = `${words(small)} ${small === 1 ? cent : cents}`
  if (!small) return big
  return /[1-9]/.test(head!) ? `${big} and ${change}` : change
}

function clock(hour: string, minute: string): string {
  const m = Number(minute)
  return m ? `${words(Number(hour))} ${m < 10 ? `oh ${words(m)}` : words(m)}` : words(Number(hour))
}

function year(text: string): string {
  const head = Number(text.slice(0, 2)), tail = Number(text.slice(2))
  if (head === 20 && tail < 10) return words(Number(text))
  return `${words(head)} ${!tail ? 'hundred' : tail < 10 ? `oh ${words(tail)}` : words(tail)}`
}

function ordinal(text: string): string {
  const said = whole(text), last = /[a-z]+$/.exec(said)![0]
  return said.slice(0, -last.length) + (ORDINALS[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`))
}

type Shape = [RegExp, (...parts: string[]) => string | undefined]
const SINGLE: Shape[] = [
  [shape(String.raw`(US|A|C|HK|S)?([$€£₹])(${AMOUNT})(?:_?(${SCALE}))?`), (land, sign, amount, short) => money(land ?? '', sign!, amount!, short)],
  [shape(String.raw`([01]?\d|2[0-3]):([0-5]\d)(am|pm)?`), (hour, minute, half) => clock(hour!, minute!) + (half ? ` ${half}` : '')],
  [shape(String.raw`(${COUNT})(?:st|nd|rd|th)`), n => ordinal(n!)],
  [shape(String.raw`(${AMOUNT})%`), n => `${decimal(n!)} percent`],
  [shape(String.raw`#(\d+)`), n => `number ${whole(n!)}`],
  [shape(String.raw`((?:19|20)\d{2})`), n => year(n!)],
  [shape(String.raw`(${AMOUNT}|\d+(?:\.\d+){2,})`), n => decimal(n!)],
]
const plain = /^\d+$/, BARE_MONEY = shape(String.raw`[$€£₹]${AMOUNT}`), SUM = /\d\s+[-–−+×x*/=<>^]\s+[$€£₹\d]/
const JOINED: Shape[] = [
  [shape(String.raw`[-−](.+)`), rest => { const said = single(rest!); return said && `minus ${said}` }],
  [shape(String.raw`(.+?)[-–](.+)`), (from, to) => {
    if (/[$€£₹]/.test(from! + to!) && !(BARE_MONEY.test(from!) && BARE_MONEY.test(to!))) return undefined
    if (plain.test(from!) && plain.test(to!) && (from!.length > 4 || to!.length > 4 || (from!.length === 3 && to!.length === 4) || /^0/.test(to!))) return undefined
    const first = single(from!), second = single(to!)
    return first && second && `${first} to ${second}`
  }],
  [shape(String.raw`(\p{L}+)(-?)(${AMOUNT})`), (name, _, n) => `${name} ${single(n!)}`],
  [shape(String.raw`(${AMOUNT})(-?)(\p{L}+)`), (n, _, unit) => unit === 's' && /^\d{4}$/.test(n!) ? undefined : `${single(n!)} ${unit}`],
]

function firstShape(shapes: Shape[], text: string): string | undefined {
  for (const [pattern, say] of shapes) {
    const found = pattern.exec(text)
    const said = found && say(...found.slice(1))
    if (said) return said
  }
}
const single = (text: string) => firstShape(SINGLE, text)

const SCALE_WORD = new RegExp(String.raw`([$€£₹]${AMOUNT}) (${SCALE})\b`, 'giu')
const PHONE = /(?<![\p{L}\d.,/$€£₹-])\+?\d[\d ()-]{8,}\d(?![\p{L}\d/%]|[.,-]\d)/gu
const isPhone = (text: string) => { const n = text.replace(/\D/g, '').length; return n >= 10 && n <= 13 && /^\+|[-(]|^\d+$|^\d{5} \d{5}$/.test(text) && !/^\d{4}-\d\d-\d\d/.test(text) && text.split(/[ -]+/).every(p => p.replace(/\D/g, '').length > 1) }

export function numbersAsWords(text: string): string {
  if (SUM.test(text)) return text
  return text
    .replace(PHONE, number => isPhone(number) ? digits(number.replace(/\D/g, '')) : number)
    .replace(SCALE_WORD, '$1_$2')
    .replace(new RegExp(String.raw`(${AMOUNT}) %`, 'g'), '$1%')
    .replace(/(?<=^|\s)(["'“‘(\[]*)(\S*\d\S*?)([.,;:!?"'”’)\]…]*)(?=\s|$)/gu, (as, before: string, token: string, after: string) => {
      const said = single(token) ?? firstShape(JOINED, token)
      return said ? before + said + after : as.replace('_', ' ')
    })
}
