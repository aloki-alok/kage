import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heldCommand } from '../held.ts'
import { floorOf, heldStep, stepOf } from '../step.ts'

const ROOT = 'a command as root'
const onServer = (command: string) => `ssh prod '${command.replaceAll("'", "'\\''")}'`
const floor = (command: string) => floorOf(stepOf(command, () => undefined))

const READS = [
  'sudo git -C /srv/app log -1 --format="%H %cI"', 'sudo git --no-pager -C /srv/app show HEAD@{1} --stat', 'sudo git -c safe.directory=/srv/app -C /srv/app rev-parse HEAD',
  'sudo git -C /srv/app log --oneline -5', 'sudo git -C /srv/app branch --show-current', 'sudo git -C /srv/app remote -v',
  'sudo journalctl -u odoo --since "1 hour ago"', 'sudo -n tail -50 /var/log/odoo/odoo.log', 'sudo -u odoo ls /srv', 'sudo /usr/bin/cat /var/log/syslog', 'sudo stat /srv/a', 'sudo wc -l /var/log/syslog',
  'sudo docker logs --tail 50 $(docker ps -q)', 'sudo docker compose -f /srv/app/compose.yml ps', 'sudo docker top web', 'sudo systemctl status odoo', 'sudo systemctl is-enabled odoo', 'sudo systemctl cat odoo', 'sudo systemctl --no-pager list-timers',
  'sudo find /srv -name "*.log"', 'sudo ss -ltnp', 'sudo dmesg -T', 'sudo crontab -l', 'sudo crontab -u odoo -l', 'sudo nginx -t', 'sudo ufw status verbose', 'sudo ls /srv | grep app', 'ls /srv | xargs sudo cat', 'ls /srv | xargs -n1 -I{} sudo cat {}',
  'for c in web db; do sudo docker logs --tail 5 $c; done', 'sudo journalctl -u odoo -g "timed out" --no-pager', 'sudo docker container ls', 'timeout 5 sudo lsof -i :80',
  'sudo journalctl -u "$SVC" --since "$(date -d yesterday +%F)"', 'sudo journalctl --since="$SINCE" -n 50', 'sudo less +G /var/log/syslog', 'sudo journalctl -xeu "$SVC" --no-pager', 'sudo journalctl -n 50 -fu "$SVC"', 'sudo docker compose -f deploy/compose.yml ps', 'sudo docker compose -p web -f compose.yml logs', 'sudo find /srv -name x 2>/dev/null', '(sudo git -C /srv/app log -1)',
]

const CHANGES = [
  'sudo docker compose --profile ps down', 'sudo docker compose --env-file ps down', 'sudo docker compose -f oci://example.com/x ps', 'sudo docker compose -f example.com/x.git ps', "sudo docker compose -p '>' down ps ps", 'sudo docker image rm x', 'sudo docker volume prune',
  "sudo find /srv -not -name '>' -delete", 'sudo find /srv -name \\> -delete', "sudo git log --grep '>' --output=/etc/x", 'sudo find /srv >(true) -delete', 'sudo git log <(true) --output=/etc/x', 'sudo find /srv {a{},-delete}', 'sudo git log &>/dev/null --output=/etc/x', 'sudo find /srv $((echo -delete); (true))', 'sudo git log "--\\\noutput=/etc/x"',
  'sudo git log --help', 'sudo git log --ext-diff', 'sudo git log --textconv', 'sudo ss -4K dst 192.0.2.1', 'sudo ss --kill dst 192.0.2.1', 'sudo ss -D /etc/x', 'sudo ss --diag=/etc/x', 'sudo lsof -nDu/etc/x', 'xargs sudo git log', 'parallel sudo git log :::: /srv/args', 'sudo git log <<X\nq\nX',
  'sudo journalctl --output-fields -u "$X"', 'sudo journalctl -D -u "$X"', 'sudo journalctl -nu "$X"', 'sudo journalctl -u "${!x}"', 'sudo journalctl "$X"', 'sudo journalctl -u -u "$X"', 'sudo journalctl -u "$@"', 'sudo journalctl -u "${X[@]}"', 'sudo journalctl -u $X', 'sudo journalctl -n "$X"', 'sudo find /srv "$X"', 'sudo ss -u "$X"',
  'sudo git -C /srv/app status', 'sudo git -C /srv/app diff', 'sudo git --git-dir=/tmp/x log', 'sudo git log $(echo --output=/etc/x)', 'sudo git log `echo --output=/etc/x`', 'sudo git log "`echo --output=/etc/x`"', "sudo git log $'--out\\x70ut=/etc/x'",
  'sudo find /srv $(echo -delete)', 'sudo docker $(echo rm) web', 'sudo docker $X web', 'sudo -u $X cat a', 'echo rm | xargs -I cat sudo cat /srv/x', 'echo restart | xargs sudo systemctl', 'sudo lsof -Du/etc/x', 'sudo docker compose config -o /etc/x', 'sudo docker compose -f $X ps', '/tmp/sudo ls', 'sudo git log --show-signature', 'sudo less +!reboot /srv/a', "parallel sudo git log ::: --output=/etc/x",
  'sudo git -C /srv/app pull', 'sudo git -C /srv/app checkout main', 'sudo git -C "/srv/x log" push', 'sudo git -C /srv/app log --output=/etc/cron.d/x', 'sudo git -C /srv/app log --outp=/etc/x', 'sudo git -C /srv/app log --out"put"=/etc/x',
  'X=--output=/etc/x; sudo git log $X', 'sudo git log {--output=/etc/x,-1}', 'echo --output=/etc/x | xargs sudo git log', 'sudo git -c core.pager=evil log', 'sudo git -c safe.directory=/x -c alias.log=!evil log', 'sudo git --exec-path=/tmp/x log',
  'sudo git -C /srv/app branch -D x', 'sudo git -C /srv/app remote add x y', 'sudo git -C /srv/app config core.pager evil',
  'sudo journalctl --vacuum-time=1s', 'sudo journalctl --vac"uum-time"=1s', 'sudo journalctl --rotate', 'sudo journalctl --cursor-file=/etc/x', 'sudo ss -K dst 192.0.2.1', 'sudo less -O/etc/x /srv/a', 'sudo dmesg -C',
  'sudo find /srv -delete', 'sudo find /srv -exec rm {} +', 'sudo find /srv -fprint /etc/x', 'echo -delete | xargs sudo find /srv',
  'sudo docker restart web', 'sudo docker exec web ls', 'sudo docker compose -f /srv/a.yml down', 'sudo systemctl restart odoo', 'sudo systemctl show-environment-x', 'sudo crontab /tmp/x', 'sudo crontab -r', 'sudo nginx -s stop', 'sudo nginx -t -c /tmp/x', 'sudo ufw disable',
  'sudo /tmp/cat x', 'sudo ./ls', 'sudo bash -c ls', 'sudo env X=1 ls', 'sudo X=1 ls', 'sudo -i cat x', 'sudo -e cat', 'sudo -s', 'sudo', 'sudo python3 x.py', 'sudo tee /srv/x', 'sudo constructor', 'doas ls',
  'sudo cat /srv/a | sudo tee /srv/b', 'sudo git log; sudo reboot', 'sudo ls $(sudo reboot)',
]

test('a read as root runs with no ask for a teammate, here and on a server', () => {
  for (const c of READS) assert.equal(heldStep(c), undefined, c)
  for (const c of READS) assert.equal(floor(onServer(c)), undefined, onServer(c))
})

test('anything else as root asks the owner, also behind a read or a disguised flag', () => {
  for (const c of CHANGES) assert.equal(heldStep(c), ROOT, c)
  for (const c of CHANGES) assert.ok(floor(onServer(c)), onServer(c))
})

test('words the local shell fills in before ssh, and keys fed to a pager, still ask', () => {
  for (const c of ['ssh prod sudo git log $(echo --output=/etc/x)', 'ssh prod "sudo git log $X"', "ssh prod sudo find /srv -not -name '>' -delete", "echo '!reboot' | ssh -tt prod 'sudo less /srv/a'", "ssh -tt prod 'sudo git log' <<< '!reboot'"]) assert.equal(heldStep(c), ROOT, c)
  assert.equal(heldStep('ssh prod "cd $DIR; sudo journalctl -u odoo -n 5"'), undefined)
  assert.equal(heldStep("ssh prod 'bash -s' <<'X'\nsudo journalctl -u odoo -n 5\nX"), undefined)
  assert.equal(heldStep("ssh prod 'bash -s' <<'X'\nsudo systemctl restart odoo\nX"), ROOT)
})

test('text the local shell fills in asks, also where the inner command quotes it', () => {
  for (const c of [
    `ssh prod "sudo git log '$X'"`, `ssh prod "sudo git log '$(echo --output=/etc/x)'"`, `ssh prod "sudo find /srv '$(echo -delete)'"`, `ssh prod "sudo journalctl '$(echo --rotate)'"`, `bash -c "sudo git log '$X'"`, `eval "sudo git log '$X'"`, `ssh prod "bash -c \\"sudo git log '$X'\\""`,
    "ssh prod 'bash -s' <<X\nsudo git log '$A'\nX", "ssh prod <<X\nsudo git log '$A'\nX", "bash <<X\nsudo git log '$A'\nX", `ssh prod "bash <<'Y'\nsudo git log '$X'\nY"`, "ssh prod <<X\nbash <<'Y'\nsudo git log '$A'\nY\nX", `ssh prod "ssh db <<'Y'\nsudo git log '$X'\nY"`, `ssh prod "docker exec -i web sh <<'Y'\nsudo git log '$X'\nY"`, `ssh prod "echo \\"\\$(sudo git log '$X')\\""`, "ssh prod <<X\necho \"\\$(sudo git log '$A')\"\nX", `ssh prod "bash <<'Y' | cat <<'Z'\nsudo git log '$X'\nY\nq\nZ"`, "ssh prod 'bash -s' <<X\nsudo git log '--\\\noutput=/etc/x'\nX", "ssh prod 'bash -s' <<X\nsudo git log \"--\\\\\noutput=/etc/x\"\nX",
  ]) assert.equal(heldStep(c), ROOT, c)
  assert.equal(heldStep("ssh prod 'bash -s' <<X\ncd $DIR\nsudo git log -1\nX"), undefined)
  assert.equal(heldStep("ssh $HOST 'bash -s' <<'X'\nsudo journalctl -u \"$u\" -n 5\nX"), undefined)
})

test('a backslash at the end of a heredoc line joins the next line, so the end word is not seen early', () => {
  assert.equal(heldStep("bash <<X\nsudo git log \"\\\nX\n\" --output=/etc/x\nX"), ROOT)
})

test('a root command written inside program code asks, because the code can build the rest of it', () => {
  for (const c of [`python3 -c "import os; os.system('sudo git log ' + '--output=/etc/x')"`, `python3 -c "import os; os.system('sudo git log -1')"`]) assert.equal(heldStep(c), ROOT, c)
})

test('a write next to a root read still asks for its own reason', () => {
  assert.equal(heldStep('sudo cat /srv/a > /etc/hosts'), 'a write to a system folder')
  assert.equal(heldStep('sudo ls /srv && rm -rf /srv/x'), 'a forced or recursive delete')
})

test('a kagelet still asks for every command as root', () => {
  for (const c of READS.filter(c => c.startsWith('sudo'))) assert.equal(heldCommand(c), ROOT, c)
})
