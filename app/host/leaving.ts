export function watchLeaving(heard: () => void) {
  addEventListener('pagehide', heard);
  document.addEventListener('visibilitychange', () => { if (document.hidden) heard(); });
}
