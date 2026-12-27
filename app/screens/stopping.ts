type Ways = { ask: (key: string) => Promise<boolean>; show: (key: string | undefined) => void; later: (run: () => void) => void };

export function stopper({ ask, show, later }: Ways) {
  let now: { key: string } | undefined;
  const clear = (mine: typeof now) => {
    if (!mine || now !== mine) return;
    now = undefined;
    show(undefined);
  };
  return {
    press(key: string) {
      if (now?.key === key) return;
      const mine = now = { key };
      show(key);
      void ask(key).then(ok => (ok ? later(() => clear(mine)) : clear(mine)));
    },
    over(key: string) { if (now?.key === key) clear(now); },
  };
}
