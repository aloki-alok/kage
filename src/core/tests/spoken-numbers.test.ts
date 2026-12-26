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
  '$1,234.50, or ₹1,23,456.78': 'one thousand two hundred thirty-four dollars and fifty cents, or one lakh twenty-three thousand four hundred fifty-six rupees and seventy-eight paise',
  '$5 million and ₹5 lakh.': 'five million dollars and five lakh rupees.',
  '₹5 lakhs, ₹2.5 crores, $5 grand, $5 mn and ₹50 L': 'five lakh rupees, two point five crore rupees, five thousand dollars, five million dollars and fifty lakh rupees',
  '$5 hundred': 'five hundred dollars',
  'We saw 120 250 3000 calls': 'We saw one hundred twenty two hundred fifty three thousand calls',
  '$5-$10': 'five dollars to ten dollars',
  'US$20, then -$40': 'twenty US dollars, then minus forty dollars',
  '($1,000)': '(one thousand dollars)',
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
  'call +91 98765 43210 or 98765-43210': 'call nine one nine eight seven six five four three two one zero or nine eight seven six five four three two one zero',
  'a 24-hour watch on Q3': 'a twenty-four hour watch on Q three',
  'PR #1016': 'PR number one thousand sixteen',
  'GPT4 took 5s at 3pm': 'GPT four took five s at three pm',
  'code 0042': 'code zero zero four two',
  'call 9812345678': 'call nine eight one two three four five six seven eight',
  'No digits here, only words.': 'No digits here, only words.',
}))

test('a shape it does not know keeps its digits, so another voice reads the sentence', () => {
  for (const odd of ['1/2 done', 'on 2026-12-26', 'commit a75a1b2d', 'call 555-1234', '10.0.0.1:80', '$12,50', '24/7', 'the 1990s', '5x5', '3:75', '1,2,3', '12:30:45', '10^6', '5 - 10', '₹10-15 lakh', '₹10-₹15 lakh', '$5-10', '$3MM']) assert.match(numbersAsWords(odd), /\d/, odd)
})
