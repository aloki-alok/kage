export const swipesByItself = (userAgent: string, touchPoints: number) => /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && touchPoints > 1);
