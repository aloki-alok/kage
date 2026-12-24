import { useEffect, useRef } from 'react';
import type { AppCard } from '../../src/core/app-contract.ts';
import { notify, setBadge } from '../host/alerts.ts';
import { ALERT_PREVIEWS, readPref } from '../host/prefs.ts';
import { alertBaseline, alertsBetween, badgeCount, noteAlert, runnerAlert } from '../hub-client/alerts.ts';
import type { Note } from '../hub-client/chat.ts';
import type { Runner } from '../hub-client/health.ts';
import { noticePlan } from '../hub-client/notify-plan.ts';
import type { Sidebar } from '../hub-client/sidebar.ts';

export function useAlerts(sidebar: Sidebar | undefined, complete: boolean, cards: AppCard[] | undefined, notes: Note[] | undefined, waits: number, notifyOn: boolean, runner: Runner, visibleKey: string) {
  const seen = useRef<Sidebar>(undefined);
  const seenCards = useRef<AppCard[]>(undefined);
  const seenNotes = useRef<Note[]>(undefined);
  const ran = useRef<Runner>(undefined);
  useEffect(() => {
    if (!sidebar || !complete) return;
    if (notifyOn) {
      const previews = readPref(ALERT_PREVIEWS) === 'on';
      const alerts = alertsBetween(seen.current, sidebar, seenCards.current, cards);
      const note = notes && noteAlert(seenNotes.current, notes);
      if (note && !sidebar.pinned.muted && !alerts.some(a => 'key' in a && a.key === note.key)) alerts.push(note);
      for (const a of alerts) notify(noticePlan(a, previews), visibleKey);
    }
    seenNotes.current = notes;
    seen.current = alertBaseline(seen.current, sidebar);
    seenCards.current = cards;
  }, [sidebar, complete, cards, notes, notifyOn, visibleKey]);
  useEffect(() => {
    if (runner.state === 'unknown') return;
    const a = runnerAlert(ran.current, runner);
    if (notifyOn && a) notify(noticePlan(a));
    ran.current = runner;
  }, [runner, notifyOn]);
  const count = badgeCount(waits, runner);
  useEffect(() => setBadge(count), [count]);
}
