export function show(screen: string) {
  const url = new URL('/screens.html', location.href);
  url.searchParams.set('screen', screen);
  const theme = document.documentElement.dataset.theme;
  if (theme) url.searchParams.set('theme', theme);
  location.assign(url);
}

export const actions = {
  onNewChat: () => show('newchat'),
  onSearch: () => show('palette'),
  onConnectors: () => show('connectors'),
  onTalk: () => show('talk'),
  onSelect: (id: string) => show(({ r1: 'thread', r2: 'talk-away', r3: 'many', r4: 'details-job', r5: 'details-kagelet', r6: 'chat', r7: 'files' } as Record<string, string>)[id] ?? 'chat'),
};
