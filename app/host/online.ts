export const online = () => navigator.onLine;

export function watchOnline(heard: () => void) {
  addEventListener('online', heard);
  addEventListener('offline', heard);
  return () => {
    removeEventListener('online', heard);
    removeEventListener('offline', heard);
  };
}
