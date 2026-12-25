import { useEffect, useRef, useState } from 'react';
import { SKIES, isSky, type SkyName } from './skies.ts';
import { Wall } from './wall.ts';

function skyInView(): SkyName {
  const middle = innerHeight * 0.55;
  const here = [...document.querySelectorAll<HTMLElement>('[data-sky]')].findLast(el => el.getBoundingClientRect().top <= middle)?.dataset.sky;
  return isSky(here) ? here : 'morning';
}

function open(canvas: HTMLCanvasElement) {
  try { return new Wall(canvas); }
  catch (problem) { console.warn('The page shows a flat wall:', problem); return undefined; }
}

export function useWall() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [sky, setSky] = useState<SkyName>('morning');
  const wall = useRef<Wall>(undefined);
  useEffect(() => {
    const made = canvas.current ? open(canvas.current) : undefined;
    wall.current = made;
    const see = () => setSky(skyInView());
    const fit = () => { made?.fit(); see(); };
    const point = (event: PointerEvent) => { if (event.pointerType === 'mouse') made?.point({ x: event.clientX / canvas.current!.clientWidth, y: event.clientY / canvas.current!.clientHeight }); };
    const leave = () => made?.point(undefined);
    const look = new MutationObserver(() => made?.look());
    look.observe(document.body, { childList: true, subtree: true });
    made?.start();
    see();
    void document.fonts.ready.then(() => made?.look());
    addEventListener('scroll', see, { passive: true });
    addEventListener('resize', fit);
    addEventListener('pointermove', point, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      made?.stop();
      look.disconnect();
      removeEventListener('scroll', see);
      removeEventListener('resize', fit);
      removeEventListener('pointermove', point);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement, { ink, theme, wall: ground } = SKIES[sky], plain = `rgb(${ground.map(c => Math.round(c * 255)).join(' ')})`;
    root.dataset.theme = theme;
    root.style.setProperty('--ink', ink);
    root.style.setProperty('--ground', plain);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', plain);
    wall.current?.sky(sky);
  }, [sky]);
  return canvas;
}
