import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PhoneView } from '../../../src/core/app-contract.ts';
import { bannerFor, flowStep, justStarted, nudgeShape, readJoining, runAction, type Local } from '../phone-flow.ts';

const view = (more: Partial<PhoneView> = {}, state: PhoneView['pairing']['state'] = 'closed'): PhoneView => ({ on: true, wanted: true, address: 'https://box.tail1.ts.net:8444', pairing: { state, coming: state === 'allowed', triesLeft: 5, waiting: [] }, phones: [], ...more });
const phone = { id: 'a', name: 'iPhone', addedAt: 1, seenAt: 2 };
const asking = (more: Partial<PhoneView> = {}): PhoneView => view({ ...more, pairing: { state: 'waiting', coming: false, triesLeft: 5, waiting: [{ id: 'w', name: 'iPhone', login: 'sam@example.com', expiresAt: 9 }] } });

const screenOf = (v: PhoneView, local: Local = justStarted) => {
  const step = flowStep(v, local);
  assert.equal(step.kind, 'setup');
  return step.kind === 'setup' ? step : undefined!;
};
const id = (v: PhoneView, local?: Local) => screenOf(v, local).screen.id;

test('phones off offers to start, and says why the last one did not work', () => {
  assert.equal(id(view({ on: true, wanted: false })), 'intro');
  assert.equal(screenOf(view({ wanted: false, problem: 'Phones are off. Kage is still removing its address from Tailscale.' })).note, 'Phones are off. Kage is still removing its address from Tailscale.');
});

test('no Tailscale on the computer is the install step', () => {
  assert.equal(id(view({ on: false, reason: 'no-tailscale-app', problem: 'x' })), 'install');
});

test('a link from Tailscale is the step that allows a secure address', () => {
  assert.equal(id(view({ link: 'https://login.tailscale.com/f/serve', problem: 'Tailscale did not open the address for phones.' })), 'secure');
});

test('any other refusal shows its own sentence', () => {
  const step = screenOf(view({ on: false, problem: 'This computer is tagged in Tailscale, so it has no owner.' }));
  assert.equal(step.screen.lead, 'This computer is tagged in Tailscale, so it has no owner.');
  assert.equal(step.screen.main?.do, 'check');
});

test('a port another program holds offers to replace exactly the port shown', () => {
  const step = flowStep(view({ problem: 'It sends to local port 4242.', reason: 'route-held', heldPort: 4242 }), justStarted);
  assert.deepEqual(step, { kind: 'replace', sentence: 'It sends to local port 4242.', port: 4242 });
});

test('a held port is offered even when phones are already listed', () => {
  assert.equal(flowStep(view({ phones: [phone], problem: 'p', reason: 'route-held', heldPort: 7 }), justStarted).kind, 'replace');
});

test('on with no phone it resumes from what the server says', () => {
  assert.equal(id(view()), 'get-tailscale');
  assert.equal(id(view({}, 'no-phone')), 'open-kage');
  assert.equal(screenOf(view({}, 'no-phone')).screen.code?.address, 'https://box.tail1.ts.net:8444');
  assert.equal(id(asking()), 'type-number');
  assert.equal(id(view({}, 'expired')), 'expired');
  assert.equal(id(view({}, 'too-many-tries')), 'locked');
  assert.equal(id(view({}, 'allowed')), 'get-tailscale');
});

test('a wrong number is said on the number screen', () => {
  const screen = screenOf({ ...asking(), pairing: { ...asking().pairing, triesLeft: 4 } }, { ...justStarted, wrong: true }).screen;
  assert.equal(screen.number?.problem, 'That number does not match. 4 tries left.');
});

const longAgo: Local = { ...justStarted, joining: { before: [], at: Date.now() - 6 * 60_000 } };
const allowed: Local = { ...justStarted, joining: { before: [], at: Date.now() } };
const pad = { id: 'p', name: 'iPad', addedAt: 3, seenAt: 3 };

test('after Allow it waits for the phone to be listed, then names that phone, then the list takes over', () => {
  const waiting = screenOf(view({}, 'allowed'), allowed).screen;
  assert.deepEqual([waiting.id, waiting.title, waiting.main], ['finishing', 'Finishing on your phone', undefined]);
  assert.equal(screenOf(view({ phones: [pad] }, 'allowed'), allowed).screen.title, 'Your iPad is connected');
  const second = screenOf(view({ phones: [phone, pad] }, 'allowed'), { ...justStarted, joining: { before: ['a'], at: Date.now() } }).screen;
  assert.equal(second.title, 'Your iPad is connected');
  assert.equal(flowStep(view({ phones: [phone] }, 'allowed'), justStarted).kind, 'list');
});

test('a phone that never collects its place ends on the number that ran out', () => {
  assert.equal(id(view({}, 'expired'), allowed), 'expired');
  assert.equal(id(view({}, 'closed'), allowed), 'expired');
  assert.equal(id(view({}, 'no-phone'), longAgo), 'expired');
  assert.equal(id(view({ pairing: { ...asking().pairing, coming: true } }), allowed), 'finishing');
});

test('a reopened page remembers that it is waiting, for as long as the claim can still come', () => {
  const kept = JSON.stringify({ before: ['a'], at: 1000 });
  assert.deepEqual(readJoining(kept, 2000), { before: ['a'], at: 1000 });
  assert.equal(readJoining(kept, 1000 + 6 * 60_000), undefined);
  for (const bad of [undefined, 'x', '{}', '{"before":1,"at":2}']) assert.equal(readJoining(bad, 2000), undefined);
});

test('with several phones asking it names none, and lists each one', () => {
  const two = view({ pairing: { state: 'several-waiting', coming: false, triesLeft: 5, waiting: [{ id: 'w', name: 'iPad', login: 'sam@example.com', expiresAt: 9 }, { id: 'x', name: 'iPhone', login: 'sam@example.com', expiresAt: 9 }] } });
  const screen = screenOf(two).screen;
  assert.deepEqual(screen.number?.phones.map(p => [p.id, p.name, p.login]), [['w', 'iPad', 'sam@example.com'], ['x', 'iPhone', 'sam@example.com']]);
  assert.equal(screenOf(asking()).screen.number?.phones.length, 1);
});

test('a problem while adding a phone replaces the code, and can be left', () => {
  const down = view({ on: false, phones: [phone], problem: 'Tailscale is not running.' }, 'allowed');
  const step = screenOf(down, { ...justStarted, adding: true }).screen;
  assert.deepEqual([step.id, step.lead, step.main?.label, step.leave, step.code], ['said', 'Tailscale is not running.', 'Check again', 'later', undefined]);
  assert.equal(flowStep(down, justStarted).kind, 'list');
});

test('a problem that comes while a phone is asking or finishing is said above the step, and the step stays', () => {
  const slow = 'Tailscale is slow to answer.';
  for (const phones of [[], [phone]]) {
    const typing = screenOf(asking({ on: false, phones, problem: slow }), { ...justStarted, adding: phones.length > 0 });
    assert.deepEqual([typing.screen.id, typing.note, bannerFor(typing, undefined)], ['type-number', slow, slow]);
  }
  const finishing = screenOf(view({ on: false, phones: [phone], problem: slow }, 'allowed'), { ...justStarted, joining: { before: ['a'], at: Date.now() } });
  assert.deepEqual([finishing.screen.id, finishing.note], ['finishing', slow]);
});

test('a phone turned away after Allow is not waited for, and is still named if it had joined', () => {
  assert.equal(id(view({}, 'refused'), allowed), 'open-kage');
  assert.equal(screenOf(view({ phones: [pad] }, 'refused'), allowed).screen.title, 'Your iPad is connected');
});

test('the next phone gets its number box when the last one was turned away after Allow', () => {
  assert.equal(id(asking(), allowed), 'type-number');
  assert.equal(id(asking(), longAgo), 'type-number');
});

test('a phone turned away never comes back later as a number that ran out', () => {
  assert.equal(id(view({}, 'refused'), longAgo), 'open-kage');
});

test('turning one phone away does not stop waiting for the phone that was let in', () => {
  const pairing = { ...view({}, 'refused').pairing, coming: true };
  assert.equal(id(view({ pairing }), allowed), 'finishing');
});

test('a new number and Done both stop waiting for the last phone', async () => {
  for (const action of ['new-number', 'done'] as const) {
    const set: Local[] = [];
    await runAction(action, { view: view(), local: allowed, change: async () => undefined, set: next => set.push(next), open: () => undefined, copy: () => undefined });
    assert.deepEqual(set.map(next => next.joining), [undefined], action);
  }
});

test('a changed computer name does not stop the phone from being added again', () => {
  const moved = view({ phones: [phone], reason: 'moved', problem: 'The name changed. Add each phone again there.' });
  assert.equal(id(moved, { ...justStarted, adding: true }), 'get-tailscale');
});

test('there is no code for Kage without an address', () => {
  const noAddress = view({ address: undefined }, 'no-phone');
  const screen = screenOf(noAddress).screen;
  assert.deepEqual([screen.id, screen.code, screen.main], ['address', undefined, undefined]);
});

test('a renamed Kage is called by its name', () => {
  const named = (v: PhoneView, local = justStarted) => { const step = flowStep(v, local, { name: 'Rex' }); return step.kind === 'setup' ? JSON.stringify(step.screen) : ''; };
  for (const shownFor of [named(view({ wanted: false })), named(view({}, 'no-phone')), named(view({}, 'too-many-tries')), named(view({ phones: [pad] }, 'allowed'), allowed)]) {
    assert.match(shownFor, /Rex/);
    assert.doesNotMatch(shownFor, /Kage/);
  }
});

test('adding another phone runs the steps again and can be left', () => {
  const add = screenOf(view({ phones: [phone] }, 'allowed'), { ...justStarted, adding: true });
  assert.equal(add.screen.id, 'get-tailscale');
  assert.equal(add.screen.leave, 'later');
});

test('an open window brings a reopened page back to the step, with phones already listed', () => {
  assert.equal(id(view({ phones: [phone] }, 'no-phone')), 'open-kage');
  assert.equal(id(asking({ phones: [phone] })), 'type-number');
});

test('a list still says what is wrong', () => {
  const step = flowStep(view({ phones: [phone], on: false, problem: 'Tailscale is not running.' }), justStarted);
  assert.deepEqual(step, { kind: 'list', problem: 'Tailscale is not running.' });
});

test('each button sends the right change', async () => {
  const sent: unknown[] = [];
  const change = async (verb: string, fields?: object) => { sent.push(fields ? [verb, fields] : verb); };
  const local: Local[] = [];
  const act = (action: Parameters<typeof runAction>[0], number?: string) => runAction(action, { view: view(), local: justStarted, change, set: next => local.push(next), open: url => sent.push(['open', url]), copy: text => sent.push(['copy', text]), ...(number && { number }) });
  await act('start');
  await act('check');
  await act('skip-get');
  await act('new-number');
  await act('download');
  await act('copy-address');
  await act('done');
  await act('add-another');
  assert.deepEqual(sent, ['on', 'on', 'open', 'open', ['open', 'https://tailscale.com/download'], ['copy', 'https://box.tail1.ts.net:8444'], 'close']);
  assert.equal(local.at(-1)?.adding, true);
});

test('the nudge is a card until it is put off, then an icon, and goes once a phone is listed', () => {
  const off = view({ wanted: false });
  const quiet = { dismissed: false, waitingOnSetup: false };
  const put = { ...quiet, dismissed: true };
  assert.equal(nudgeShape(off, quiet), 'card');
  assert.equal(nudgeShape(off, put), 'icon');
  assert.equal(nudgeShape(view(), put), 'icon');
  assert.equal(nudgeShape(view(), quiet), undefined);
  assert.equal(nudgeShape(off, { ...quiet, waitingOnSetup: true }), undefined);
  assert.equal(nudgeShape(off, { ...put, waitingOnSetup: true }), undefined);
  assert.equal(nudgeShape(view({ wanted: false, phones: [phone] }), quiet), undefined);
  assert.equal(nudgeShape(view({ phones: [phone] }), put), undefined);
  assert.equal(nudgeShape(undefined, put), undefined);
});

test('with no phone listed every step can cancel the setup', () => {
  const leave = (v: PhoneView) => screenOf(v).screen.leave;
  assert.equal(leave(view()), 'cancel');
  assert.equal(leave(view({}, 'no-phone')), 'cancel');
  assert.equal(leave(asking()), 'cancel');
  assert.equal(leave(view({}, 'expired')), 'cancel');
  assert.equal(leave(view({ on: false, reason: 'no-tailscale-app', problem: 'x' })), 'cancel');
  assert.equal(leave(view({ on: false, problem: 'Tagged.' })), 'cancel');
  assert.equal(leave(view({ wanted: false })), undefined);
});

test('the connected step offers no way out but its own two buttons', () => {
  assert.equal(screenOf(view({ phones: [phone] }, 'allowed'), allowed).screen.leave, undefined);
});

test('a broken connection with phones already listed can still turn phones off', () => {
  const broken = view({ on: false, reason: 'no-tailscale-app', problem: 'x', phones: [phone] });
  assert.equal(screenOf(broken).screen.leave, 'off');
  assert.equal(screenOf(broken, { ...justStarted, adding: true }).screen.leave, 'later');
});

test('a refusal is said once', () => {
  const tagged = flowStep(view({ on: false, problem: 'Tagged.' }), justStarted);
  assert.equal(bannerFor(tagged, 'Tagged.'), undefined);
  assert.equal(bannerFor(flowStep(view({ reason: 'no-tailscale-app', problem: 'x' }), justStarted), 'Tailscale is not on this computer.'), undefined);
  assert.equal(bannerFor(flowStep(view({ reason: 'route-held', heldPort: 1, problem: 'Held.' }), justStarted), 'Held.'), undefined);
  assert.equal(bannerFor(flowStep(view({ link: 'https://login.tailscale.com/x', problem: 'y' }), justStarted), 'y'), undefined);
  assert.equal(bannerFor(flowStep(view({ wanted: false }), justStarted), 'Kage could not save that, so phones stay off.'), 'Kage could not save that, so phones stay off.');
  assert.equal(bannerFor(flowStep(view({ wanted: false, problem: 'Still removing.' }), justStarted), undefined), 'Still removing.');
  assert.equal(bannerFor(flowStep(view({ phones: [phone] }), justStarted), 'Give the phone a name.'), 'Give the phone a name.');
  assert.equal(bannerFor(flowStep(view({ phones: [phone], problem: 'Down.' }), justStarted), 'Down.'), 'Down.');
});

test('Allow remembers who was listed, and Not mine turns one phone away', async () => {
  const sent: unknown[] = [], set: Local[] = [];
  const change = async (verb: string, fields?: object) => { sent.push([verb, fields]); return { ...view({ phones: [phone] }, 'allowed'), answer: { kind: 'allowed' as const } }; };
  const acts = { view: { ...asking(), phones: [phone] }, local: justStarted, change, set: (next: Local) => set.push(next), open: () => undefined, copy: () => undefined };
  await runAction('allow', { ...acts, value: '123456' });
  assert.deepEqual(set[0]?.joining?.before, ['a']);
  await runAction('not-mine', { ...acts, value: 'w' });
  assert.deepEqual(sent, [['allow', { number: '123456' }], ['deny', { id: 'w' }]]);
});

test('Not mine waits while another answer is being sent, so it cannot turn away the phone just let in', async () => {
  const sent: string[] = [];
  const acts = { view: asking(), local: justStarted, value: 'w', change: async (verb: string) => void sent.push(verb), set: () => undefined, open: () => undefined, copy: () => undefined };
  await runAction('not-mine', { ...acts, busy: true });
  assert.deepEqual(sent, []);
  await runAction('not-mine', { ...acts, busy: false });
  assert.deepEqual(sent, ['deny']);
});

test('each thing Tailscale waits for has its own step, said once', () => {
  const steps = { off: 'turn-on', 'signed-out': 'sign-in', 'needs-approval': 'approval', unknown: 'unknown' } as const;
  for (const [tailscale, step] of Object.entries(steps)) {
    const shown = screenOf(view({ on: false, problem: 'Tailscale is not running.', tailscale: tailscale as keyof typeof steps }));
    assert.equal(shown.screen.id, step);
    assert.equal(shown.screen.leave, 'cancel');
    assert.equal(bannerFor(shown, 'Tailscale is not running.'), undefined);
  }
});

test('the Tailscale steps open Tailscale or its approval page', async () => {
  const did: string[] = [];
  const acts = { view: view(), local: justStarted, change: async () => undefined, set: () => undefined, copy: () => undefined, open: (url: string) => { did.push(url); }, openTailscale: async () => { did.push('app'); } };
  await runAction('open-tailscale', acts);
  await runAction('sign-in', acts);
  await runAction('open-approval', acts);
  assert.deepEqual(did, ['app', 'app', 'https://login.tailscale.com/admin/machines']);
});
