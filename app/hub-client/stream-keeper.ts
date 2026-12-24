export type Stream = { close: () => void };
export type StreamEvents = { heard: () => void; closed: () => void };
type Ways = { now: () => number; connect: (on: StreamEvents) => Stream; silent: () => void };

const SILENT_MS = 25_000;
const WAKE_GAP_MS = 5_000;
const FIRST_RETRY_MS = 1_000;
const MOST_RETRY_MS = 30_000;

export function keepStream({ now, connect, silent }: Ways) {
  let stream: Stream | undefined, newest = 0, openedAt = 0, heardAt = 0, failures = 0, retryAt = 0, stopped = false;

  function drop() {
    stream?.close();
    stream = undefined;
    newest++;
    retryAt = now() + Math.min(MOST_RETRY_MS, FIRST_RETRY_MS * 2 ** failures++);
  }

  function open() {
    const mine = ++newest;
    openedAt = heardAt = now();
    stream = connect({
      heard: () => { if (mine === newest) { heardAt = now(); failures = 0; } },
      closed: () => { if (mine === newest) drop(); },
    });
  }

  open();
  return {
    tick() {
      if (stopped) return;
      if (!stream) { if (now() >= retryAt) open(); return; }
      if (now() - heardAt < SILENT_MS) return;
      drop();
      silent();
    },
    wake() {
      if (stopped || now() - openedAt < WAKE_GAP_MS) return;
      stream?.close();
      open();
    },
    stop() {
      stopped = true;
      stream?.close();
    },
  };
}
