import { useEffect } from 'react';

export function useVisibleHeight() {
  useEffect(() => {
    const view = window.visualViewport, root = document.documentElement;
    if (!view) return;
    const fit = () => {
      root.style.setProperty('--vvh', `${view.height}px`);
      if (view.height < window.innerHeight) window.scrollTo(0, 0);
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
