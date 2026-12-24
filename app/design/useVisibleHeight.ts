import { useEffect } from 'react';
import { fitOf } from './visible-height.ts';
import { movedByApp } from './still-press.ts';

export function useVisibleHeight() {
  useEffect(() => {
    const view = window.visualViewport, root = document.documentElement;
    if (!view) return;
    let shown = 0;
    const reveal = () => { const field = document.activeElement; if (!field?.matches('input, textarea')) return; movedByApp(); field.scrollIntoView({ block: 'nearest' }); };
    const fit = () => {
      const { height, toTop } = fitOf(view, window.innerHeight);
      root.style.setProperty('--vvh', `${height}px`);
      if (toTop) { movedByApp(); window.scrollTo(0, 0); }
      if (height < shown) requestAnimationFrame(reveal);
      shown = height;
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
      root.style.removeProperty('--vvh');
    };
  }, []);
}
