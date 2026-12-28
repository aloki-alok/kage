import { runKage, type AppReport, type AppRun } from './run.ts';

export type ClaudeState = 'checking' | 'in' | 'out' | 'waiting' | 'failed' | 'offline' | 'unknown';
export type ClaudeWays = { run: (run: AppRun) => Promise<AppReport>; online: () => boolean };

const saysSignedOut = (report: AppReport) => report.problems.some(p => p.fix && 'run' in p.fix && p.fix.run === 'claude-sign-in');

export function claudeSignIn({ run, online }: ClaudeWays) {
  let state: ClaudeState = 'checking', attempt = 0;
  const watchers = new Set<() => void>();
  function set(next: ClaudeState) {
    if (next === state) return;
    state = next;
    for (const heard of watchers) heard();
  }
  const stopWaiting = () => { attempt++; void run('claude-sign-in-cancel'); };
  async function check() {
    const before = state;
    const got = await run('claude-status');
    if (got.ok) {
      if (state === 'waiting') stopWaiting();
      return set('in');
    }
    if (state !== before || state === 'waiting' || state === 'failed') return;
    set(!saysSignedOut(got) ? 'unknown' : online() ? 'out' : 'offline');
  }
  function recheck() {
    set('checking');
    return check();
  }
  async function start() {
    if (!online()) return set('offline');
    const mine = ++attempt;
    set('waiting');
    const got = await run('claude-sign-in');
    if (mine === attempt) set(got.ok ? 'in' : 'failed');
  }
  function cancel() {
    stopWaiting();
    set('out');
  }
  const watch = (heard: () => void) => { watchers.add(heard); return () => { watchers.delete(heard); }; };
  return { state: () => state, watch, check, recheck, start, cancel };
}

export type ClaudeSignIn = ReturnType<typeof claudeSignIn>;

const PREVIEW_MS = 1200;
const report = (ok: boolean): AppReport => ({ ok, summary: '', fine: [], problems: ok ? [] : [{ say: '', tone: 'todo', fix: { run: 'claude-sign-in' } }] });
const pretend = async (run: AppRun) => {
  if (run === 'claude-sign-in') await new Promise(done => setTimeout(done, PREVIEW_MS));
  return report(run !== 'claude-status');
};

export const liveClaude = (preview: boolean, online: () => boolean) => claudeSignIn({ run: preview ? pretend : runKage, online: () => preview || online() });
