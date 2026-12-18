export type PictureSize = { width: number; height: number };

export function pictureBox(size: PictureSize | undefined, widest: number, tallest: number): (PictureSize & { cropped: boolean }) | undefined {
  if (!size || !(size.width > 0) || !(size.height > 0)) return undefined;
  const width = Math.min(size.width, widest);
  const height = Math.round(size.height * width / size.width);
  return height > tallest ? { width, height: tallest, cropped: true } : { width, height, cropped: false };
}
