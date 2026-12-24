import { useEffect } from 'react';
import { fitOf } from './visible-height.ts';

export function useVisibleHeight() {
  useEffect(() => {
    const view = window.visualViewport, root = document.documentElement;
    if (!view) return;
    const fit = () => {
      const { height, toTop } = fitOf(view, window.innerHeight);
      root.style.setProperty('--vvh', `${height}px`);
      if (toTop) window.scrollTo(0, 0);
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
