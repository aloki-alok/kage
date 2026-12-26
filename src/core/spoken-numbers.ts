const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const SCALES: [number, string][] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [100, 'hundred']]
const INDIAN: [number, string][] = [[1e7, 'crore'], [1e5, 'lakh'], [1e3, 'thousand'], [100, 'hundred']]
const ORDINALS: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
const MONEY: Record<string, [string, string, string, string]> = { '$': ['dollar', 'dollars', 'cent', 'cents'], '€': ['euro', 'euros', 'cent', 'cents'], '£': ['pound', 'pounds', 'penny', 'pence'], '₹': ['rupee', 'rupees', 'paisa', 'paise'] }
const SHORT: Record<string, string> = { k: 'thousand', m: 'million', b: 'billion', bn: 'billion', l: 'lakh', cr: 'crore' }
const LONGEST_NUMBER = 9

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

function money(sign: string, amount: string, short?: string): string {
  const [one, many, cent, cents] = MONEY[sign]!, [head, part] = amount.split('.')
  if (short) return `${decimal(amount)} ${SHORT[short.toLowerCase()]} ${many}`
  if (part?.length !== 2) return `${decimal(amount)} ${amount === '1' ? one : many}`
  const small = Number(part), big = `${whole(head!)} ${head === '1' ? one : many}`, change = `${words(small)} ${small === 1 ? cent : cents}`
  return !small ? big : Number(head) ? `${big} and ${change}` : change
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

const N = String.raw`\d+(?:,\d{2,3})*`

export function numbersAsWords(text: string): string {
  return text
    .replace(new RegExp(String.raw`([$€£₹])\s?(${N}(?:\.\d+)?)(?:\s?(k|m|bn|b|l|cr)\b)?`, 'gi'), (_, sign: string, amount: string, short?: string) => money(sign, amount, short))
    .replace(/\b(\d{1,2}):(\d{2})(?!\d|:)/g, (_, hour: string, minute: string) => clock(hour, minute))
    .replace(/#(?=\d)/g, 'number ')
    .replace(new RegExp(String.raw`(${N})(?:st|nd|rd|th)\b`, 'g'), (_, n: string) => ordinal(n))
    .replace(/(\d)\s?[-–]\s?(?=[\d$€£₹])/g, '$1 to ')
    .replace(/(^|\s)[-−](?=\d)/g, '$1minus ')
    .replace(/(\d)\s?%/g, '$1 percent')
    .replace(/(?<![\d.,])(?:19|20)\d{2}(?![\d.,]*\d)/g, year)
    .replace(new RegExp(String.raw`([\p{L}]?)(${N}(?:\.\d+)*)([\p{L}]?)`, 'gu'), (_, before: string, n: string, after: string) => `${before}${before && ' '}${decimal(n)}${after && ' '}${after}`)
}
