export function readPref(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch (e) {
    if (e instanceof DOMException) return undefined;
    throw e;
  }
}

export function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    if (!(e instanceof DOMException)) throw e;
  }
}

export const roomy = () => matchMedia('(min-width: 1100px)').matches;

export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard.writeText(text).then(() => true, (e: unknown) => {
    if (e instanceof DOMException) return false;
    throw e;
  });
}
