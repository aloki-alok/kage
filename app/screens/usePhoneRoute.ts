import { useEffect, useState } from 'react';
import { createPhoneRoutes, type PhoneNow } from './phone-route.ts';
import { swipesByItself } from './own-back.ts';

function linked() {
  const url = new URL(location.href), link = url.searchParams.get('open') ?? undefined;
  url.searchParams.delete('open');
  if (link !== undefined) history.replaceState(history.state, '', `${url.pathname}${url.search}`);
  return link;
}

export function usePhoneRoute() {
  const [routes] = useState(() => createPhoneRoutes(history, linked(), { swipes: swipesByItself(navigator.userAgent, navigator.maxTouchPoints) }));
  const [now, setNow] = useState<PhoneNow>(routes.now);
  useEffect(() => routes.watch(setNow), [routes]);
  useEffect(() => {
    const popped = (event: PopStateEvent) => routes.popped(event.state);
    addEventListener('popstate', popped);
    routes.start();
    return () => removeEventListener('popstate', popped);
  }, [routes]);
  return { routes, ...now };
}
