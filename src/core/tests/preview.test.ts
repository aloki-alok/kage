import { test } from 'node:test'
import assert from 'node:assert/strict'
import { approvalPreview, cardTitle } from '../preview.ts'

test('a shell command shows as itself, with real line breaks, not as escaped JSON', () => {
  assert.equal(approvalPreview('Bash', { command: 'cd /srv &&\n  ./deploy.sh "prod"', description: 'Deploy' }), 'cd /srv &&\n  ./deploy.sh "prod"')
})

test('a card title is the step in plain words: its description first, then the file or the first command line', () => {
  assert.equal(cardTitle('Bash', { command: 'git push origin main', description: 'Push the fix to main' }), 'Push the fix to main')
  assert.equal(cardTitle('Bash', { command: 'ls -la\n-p' }), 'ls -la')
  assert.equal(cardTitle('Edit', { file_path: '/a/b.py' }), '/a/b.py')
  assert.equal(cardTitle('mcp__x__browser_click', { description: 'mail.example.com: click Send' }), 'mail.example.com: click Send')
  assert.equal(cardTitle('Read', {}), '')
})

test('an edit shows the file, then the lines it removes and adds', () => {
  assert.equal(
    approvalPreview('Edit', { file_path: '/a/b.py', old_string: 'x = 1\ny = 2', new_string: 'x = 3' }),
    '/a/b.py\n- x = 1\n- y = 2\n+ x = 3',
  )
  assert.equal(
    approvalPreview('MultiEdit', { file_path: '/a/b.py', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] }),
    '/a/b.py\n- a\n+ b\n\n- c\n+ d',
  )
})

test('a new file shows its path, then its content', () => {
  assert.equal(approvalPreview('Write', { file_path: '/a/n.md', content: '# Title\nbody' }), '/a/n.md\n# Title\nbody')
})

test('any other tool shows one field per line, long text kept whole', () => {
  assert.equal(
    approvalPreview('mcp__claude_ai_Slack__slack_send_message', { channel_id: 'C1', message: 'Hi team\nline 2', unfurl: false, blocks: [1] }),
    'channel_id: C1\nmessage: Hi team\n  line 2\nunfurl: false\nblocks: [1]',
  )
})

test('a schedule with a probe shows the pinned command with real line breaks ahead of the trigger', () => {
  assert.equal(
    approvalPreview('mcp__kage__schedule', { on_channel: { channel: 'CTEST9', match: '^ERROR' }, probe: { command: 'cd /srv &&\n./read.sh "prod"', reads: ['/var/log/app.log'] }, prompt: 'triage it' }),
    'command: cd /srv &&\n  ./read.sh "prod"\nreads: ["/var/log/app.log"]\non_channel: {"channel":"CTEST9","match":"^ERROR"}\nprompt: triage it',
  )
})

test('an edit that changes every match says so, since the card shows the lines once', () => {
  assert.equal(approvalPreview('Edit', { file_path: '/a/b.py', old_string: '100', new_string: '0', replace_all: true }), '/a/b.py\nEvery match in the file:\n- 100\n+ 0')
  assert.equal(approvalPreview('MultiEdit', { file_path: '/a/b.py', edits: [{ old_string: '1', new_string: '2' }, { old_string: '3', new_string: '4', replace_all: true }] }), '/a/b.py\n- 1\n+ 2\n\nEvery match in the file:\n- 3\n+ 4')
})
