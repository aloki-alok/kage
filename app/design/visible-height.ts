const ZOOMED = 1.01;

export function fitOf(view: { height: number; scale: number }, layout: number) {
  const height = Math.round(view.height * view.scale);
  return { height, toTop: view.scale < ZOOMED && height < layout };
}
