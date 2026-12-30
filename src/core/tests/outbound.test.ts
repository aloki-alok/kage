import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { slackPlain, findSecret, guardVerdict, layoutRefusal, safeReply, secretRefusal, splitForSlack, kageFooter, ownerPost, FOOTER_ID } from '../outbound.ts'
import { maskSecrets } from '../chat.ts'

describe('person mentions over Slack always use the user id, so they highlight', () => {
  test('a person mention stays <@U…> so Slack renders it as a real mention', () => {
    assert.equal(safeReply('Handing this to <@UTEST0001>, over to you.'), 'Handing this to <@UTEST0001>, over to you.')
  })
  test('a labelled mention <@U…|name> is kept too', () => {
    assert.equal(safeReply('ping <@UTEST0001|sam>'), 'ping <@UTEST0001|sam>')
  })
  test('crowd pings never go out: @channel, @here, @everyone lose the tag', () => {
    assert.equal(safeReply('<!channel> heads up'), 'channel heads up')
    assert.equal(safeReply('<!here> quick note'), 'here quick note')
    assert.equal(safeReply('<!everyone|@everyone> all'), 'everyone all')
  })
  test('a user group is a crowd too: it drops to a plain label', () => {
    assert.equal(safeReply('<!subteam^S123|@devs> look'), '@devs look')
    assert.equal(safeReply('<!subteam^S123> look'), '@group look')
  })
})

describe('a long table split across messages stays a table', () => {
  const rows = Array.from({ length: 60 }, (_, i) => `+1555010${String(i).padStart(4, '0')}  Org ${i}`)
  const text = `*Idle numbers*\n\`\`\`\n${rows.join('\n')}\n\`\`\`\nDone.`
  test('a cut inside a ``` block closes it there and reopens it in the next part', () => {
    const parts = splitForSlack(text, 400)
    assert.ok(parts.length >= 3)
    for (const p of parts) assert.equal(p.split('```').length % 2, 1, `unbalanced part:\n${p}`)
    assert.ok(parts.every(p => p.length <= 400))
    for (const r of rows) {
      const p = parts.find(x => x.includes(r))
      assert.ok(p, r)
      assert.equal(p.slice(0, p.indexOf(r)).split('```').length % 2, 0, `outside a block: ${r}`)
    }
  })
})

describe('a cut never leaves an empty code block', () => {
  test('a cut just before the closing fence', () => {
    const text = `\`\`\`\n${'a'.repeat(386)}\n\`\`\`\nafter`
    const parts = splitForSlack(text, 400)
    assert.ok(parts.every(p => !p.includes('```\n```')), JSON.stringify(parts))
    assert.ok(parts.join('\n').includes('after'))
  })
  test('a limit too small for the fences still ends and keeps the text', () => {
    assert.equal(splitForSlack('abcdef', 5).join(''), 'abcdef')
  })
  test('a line longer than a whole message, inside a block', () => {
    const parts = splitForSlack(`\`\`\`\n${'b'.repeat(900)}\n\`\`\``, 400)
    assert.ok(parts.every(p => p.replaceAll('`', '').trim()), JSON.stringify(parts))
    assert.equal(parts.join('').replace(/[`\n]/g, ''), 'b'.repeat(900))
  })
})

describe('code blocks fit the Slack thread panel', () => {
  const wide = '+15550100248  Riverside Learning Academy Orga  never        2026-11-30'
  test('refuses a row wider than 60 characters inside a block, and says how to fix it', () => {
    assert.match(layoutRefusal(`Idle numbers:\n\`\`\`\n${wide}\n\`\`\``) ?? '', /60/)
  })
  test('also when the row sits on the fence line', () => {
    assert.ok(layoutRefusal(`\`\`\`${wide}\n\`\`\``))
  })
  test('a bar counts as one character: a 60-wide row of bars passes, 61 does not', () => {
    assert.equal(layoutRefusal(`\`\`\`\n${'█'.repeat(53)} 42 (5)\n\`\`\``), undefined)
    assert.ok(layoutRefusal(`\`\`\`\n${'█'.repeat(54)} 42 (5)\n\`\`\``))
  })
  test('long prose outside a block, and a log passed as wide, are left alone', () => {
    assert.equal(layoutRefusal(`${wide} ${wide}`), undefined)
    assert.equal(layoutRefusal(`\`\`\`\n${wide}\n\`\`\``, { wide: true }), undefined)
  })
})

describe('long replies', () => {
  test('splits on line breaks under the limit and keeps every line', () => {
    const text = Array.from({ length: 50 }, (_, i) => `line ${i} ${'x'.repeat(80)}`).join('\n')
    const parts = splitForSlack(text, 1000)
    assert.ok(parts.every(p => p.length <= 1000))
    assert.equal(parts.join('\n'), text)
  })
  test('hard-splits a single line longer than the limit', () => {
    const parts = splitForSlack('y'.repeat(2500), 1000)
    assert.equal(parts.length, 3)
    assert.ok(parts.every(p => p.length <= 1000))
    assert.equal(parts.join(''), 'y'.repeat(2500))
  })
})

describe('secrets never go to a thread', () => {
  test('flags the leak that happened: a password in a code span after the word password', () => {
    const leak = 'Temp AWS console password for Sam (user `sam`, sign in at <https://123456789012.signin.aws.amazon.com/console>):\n`Qx7#example-not-a-real-pw`\nIt works once.'
    assert.ok(findSecret(leak))
  })
  test('flags well-known token shapes', () => {
    for (const s of ['key AKIAIOSFODNN7EXAMPLE here', 'xoxb-1234567890-abcdefghij', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
      '-----BEGIN OPENSSH PRIVATE KEY-----', 'OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuv'])
      assert.ok(findSecret(s), s)
  })
  test('leaves normal work details alone', () => {
    for (const s of ['The temp password comes from the owner separately, never in Slack threads.',
      'SSM into `i-0abc123def4567890`, role `arn:aws:iam::123456789012:role/staging-ssm`',
      'Reset rows 3329 to 3335 at 21:00 UTC; head `16d8041a8`, run `aws ssm start-session --target i-0abc123def4567890`',
      'password reset flow fails in `resetPasswordController.ts`'])
      assert.equal(findSecret(s), undefined, s)
  })
})

describe('who may put a secret in a thread', () => {
  const pw = 'Temp password:\n`Qx7#example-not-a-real-pw`'
  test('refused by default, even for the owner', () => {
    assert.ok(secretRefusal(pw, { fromOwner: true }))
  })
  test('the owner can ask for it', () => {
    assert.equal(secretRefusal(pw, { fromOwner: true, ownerAsked: true }), undefined)
  })
  test('a teammate task cannot, even if the reply claims the owner asked', () => {
    assert.match(secretRefusal(pw, { fromOwner: false, ownerAsked: true }) ?? '', /teammate/)
  })
  test('private replies and secret-free text pass', () => {
    assert.equal(secretRefusal(pw, { fromOwner: false, private: true }), undefined)
    assert.equal(secretRefusal('done, rows reset', { fromOwner: false }), undefined)
  })
})

describe('slackPlain', () => {
  test('escapes the three characters Slack treats as markup, so other people\'s text cannot ping or link', () => {
    assert.equal(slackPlain('<!channel> a & b <https://x.test|y>'), '&lt;!channel&gt; a &amp; b &lt;https://x.test|y&gt;')
  })
})

test('a guard lets a message out only on an exact SEND; anything else holds it', () => {
  assert.deepEqual(guardVerdict('SEND'), { send: true, reason: '' })
  assert.deepEqual(guardVerdict('send.\n'), { send: true, reason: '' })
  assert.deepEqual(guardVerdict('HOLD: shares a server ip'), { send: false, reason: 'shares a server ip' })
  for (const out of ['', 'SENDING it now', 'I think SEND', 'Sure! SEND']) assert.equal(guardVerdict(out).send, false, out)
})

describe('a post from the owner account shows it is Kage at its foot', () => {
  test('the footer names the asker, or who the news is from, and nobody on the owner\'s own ask', () => {
    assert.equal(kageFooter('Kage'), '🥷 Kage')
    assert.equal(kageFooter('Kage', { asked: 'Sam' }), '🥷 Kage · asked by Sam')
    assert.equal(kageFooter('Kage', { from: 'Sam' }), '🥷 Kage · from Sam')
    assert.equal(kageFooter('Kage', { via: 'price-watch' }), '🥷 Kage · price-watch')
    assert.equal(kageFooter('Kage', { via: 'price-watch', asked: 'Sam' }), '🥷 Kage · price-watch · asked by Sam')
  })
  test('Slack gets the text in sections and the footer as a marked context line; the plain text carries the footer too', () => {
    const m = ownerPost('Kage', 'We meet at 3 pm.', { asked: 'Sam' })
    assert.equal(m.text, 'We meet at 3 pm.\n_🥷 Kage · asked by Sam_')
    assert.deepEqual(m.blocks, [
      { type: 'section', text: { type: 'mrkdwn', text: 'We meet at 3 pm.' } },
      { type: 'context', block_id: FOOTER_ID, elements: [{ type: 'mrkdwn', text: '🥷 Kage · asked by Sam' }] },
    ])
  })
  test('a footer the session typed itself is dropped, so the post shows one footer', () => {
    for (const typed of ['We meet at 3 pm.\n_🥷 Kage · asked by Sam_', 'We meet at 3 pm. _:ninja: Kage · asked by Sam_', 'We meet at 3 pm.\n🥷 Kage\n'])
      assert.equal(ownerPost('Kage', typed, { asked: 'Sam' }).text, 'We meet at 3 pm.\n_🥷 Kage · asked by Sam_', typed)
    assert.equal(ownerPost('Kage', 'Ask Kage · it knows.').text, 'Ask Kage · it knows.\n_🥷 Kage_')
  })
  test('a part longer than one Slack section splits into several sections', () => {
    const long = Array.from({ length: 120 }, (_, i) => `line ${i} ${'x'.repeat(30)}`).join('\n')
    const sections = ownerPost('Kage', long).blocks.filter(b => b.type === 'section') as { text: { text: string } }[]
    assert.ok(sections.length > 1)
    assert.ok(sections.every(b => b.text.text.length <= 3000))
  })
})

test('a very long line is never cut through an emoji', () => {
  for (let pad = 0; pad < 3; pad++) for (const part of splitForSlack('a'.repeat(pad) + '🙏'.repeat(60), 50)) assert.ok(part.isWellFormed(), `pad ${pad}`)
})

describe('one list of secret shapes', () => {
  const SHAPES = [
    '{"password": "Zq7fake-not-real-pw"}', 'sk_live_FAKEfake1234567890ab', 'xapp-1-AFAKE-123456-abcdef', 'postgres://app:Zq7fakepw@db.example.com/x',
    'AIzaFAKEfakeFAKEfakeFAKEfakeFAKEfake123', `glpat-${'FAKEfake'.repeat(3)}`, 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.ZmFrZXNpZ25hdHVyZQ', 'Authorization: Bearer FAKEfake1234567890abcdef',
    'DB_PASSWORD=Zq7fake-not-real-pw', 'api_key: "Zq7fakeFAKEvalue99"',
    'password=correct-horse-fake', 'secret = Fakeletters!', 'token=https://hooks.example.com/T0FAKE/B0FAKE/fakefake', 'webhook_secret: https://hooks.example.com/fake/fake',
  ]
  const SENTENCES = [
    'password: see the onboarding page', 'The API key is in the dashboard under settings.', 'Use a Bearer token in the Authorization header.', 'Bearer authentication works here.', 'secrets.json is mode 600',
    'Connect with postgres://localhost:5432/app', 'Open https://user@example.com/repo', 'The task-runner sk-ip list is fine', 'Run eyJ is not a token', 'password reset flow fails in `resetPasswordController.ts`', 'secret_name = "production"',
  ]
  test('every shape is refused in a thread and masked in the chat reader', () => {
    for (const s of SHAPES) assert.ok(findSecret(s), s)
    for (const s of SHAPES.filter(x => !/password|api_key|secret|token=/i.test(x))) {
      const secret = s.split(' ').at(-1)!.split('@')[0]!
      assert.ok(!maskSecrets(s, []).includes(secret), `chat: ${s} -> ${maskSecrets(s, [])}`)
    }
  })
  test('normal sentences about secrets are not refused', () => {
    for (const s of SENTENCES) assert.equal(findSecret(s), undefined, s)
  })
})
