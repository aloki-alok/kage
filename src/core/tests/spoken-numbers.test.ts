import { test } from 'node:test'
import assert from 'node:assert/strict'
import { numbersAsWords } from '../spoken-numbers.ts'

const says = (table: Record<string, string>) => { for (const [written, spoken] of Object.entries(table)) assert.equal(numbersAsWords(written), spoken) }

test('money is said whole, in its own currency', () => says({
  'It cost $0.52.': 'It cost fifty-two cents.',
  'It cost $12,500.': 'It cost twelve thousand five hundred dollars.',
  '₹1,23,456 went out': 'one lakh twenty-three thousand four hundred fifty-six rupees went out',
  '$1': 'one dollar',
  '$1.01': 'one dollar and one cent',
  '€3.00': 'three euros',
  '$2.5M raised': 'two point five million dollars raised',
  '₹3 cr': 'three crore rupees',
  '$3.1415': 'three point one four one five dollars',
}))

test('counts, decimals, versions and percentages', () => says({
  '0 left, 21 done, 100 more': 'zero left, twenty-one done, one hundred more',
  '1,234,567 calls': 'one million two hundred thirty-four thousand five hundred sixty-seven calls',
  '3.05 minutes': 'three point zero five minutes',
  'version 0.14.0 is out': 'version zero point fourteen point zero is out',
  'up 4.5%, down -3': 'up four point five percent, down minus three',
}))

test('times, dates and years', () => says({
  'at 3:45 pm': 'at three forty-five pm',
  'at 9:05 and 10:00': 'at nine oh five and ten',
  'on 26th December 2026, not 2005 or 1900': 'on twenty-sixth December twenty twenty-six, not two thousand five or nineteen hundred',
  'the 1st, 2nd, 3rd, 12th, 20th': 'the first, second, third, twelfth, twentieth',
  '3-5 days': 'three to five days',
}))

test('names with digits, issue numbers, codes and long numbers', () => says({
  'PR #1016': 'PR number one thousand sixteen',
  'GPT4 took 5s at 3pm': 'GPT four took five s at three pm',
  'code 0042': 'code zero zero four two',
  'call 9812345678': 'call nine eight one two three four five six seven eight',
  'No digits here, only words.': 'No digits here, only words.',
}))
