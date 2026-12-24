export const CHROME_MAC = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

export function appWindowCommand(url: string, platform: NodeJS.Platform, exists: (path: string) => boolean): string[] {
  if (platform !== 'darwin') return ['xdg-open', url]
  return exists(CHROME_MAC) ? [CHROME_MAC, `--app=${url}`] : ['open', url]
}
