import { useEffect, useRef, useState } from 'react';
import art from './media/installer.jpg';
import icon from './media/kage-icon.png';
import { throwable } from './throwable.ts';
import styles from './landing.module.css';

const REST = 14;
const over = (a: DOMRect, b: DOMRect) => {
  const x = a.left + a.width / 2, y = a.top + a.height / 2;
  return x > b.left - 30 && x < b.right + 30 && y > b.top - 30 && y < b.bottom + 30;
};

export function Installer() {
  const app = useRef<HTMLButtonElement>(null), folder = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null), moveFocus = useRef(false);
  const [inside, setInside] = useState(false), [near, setNear] = useState(false);
  useEffect(() => {
    const el = app.current;
    if (!el || inside) return;
    const above = () => Boolean(folder.current && over(el.getBoundingClientRect(), folder.current.getBoundingClientRect()));
    return throwable(el, { rest: REST, home: true, onDrag: () => setNear(above()), onDrop: () => { setNear(false); setInside(above()); } }).stop;
  }, [inside]);
  useEffect(() => {
    if (moveFocus.current) (inside ? back.current : app.current)?.focus();
    moveFocus.current = false;
  }, [inside]);
  const put = (to: boolean) => { moveFocus.current = true; setInside(to); };
  return (
    <div className={styles.installer} data-cast="44" data-round="14">
      <div className={styles.titlebar} aria-hidden="true"><i /><i /><i /><span>Kage</span></div>
      <div className={styles.desk} style={{ backgroundImage: `url("${art}")` }}>
        {!inside && <button ref={app} type="button" className={styles.appIcon} onClick={event => { if (event.detail === 0) put(true); }} aria-label="Kage. Drag it to Applications"><img src={icon} alt="" draggable={false} /><span>Kage</span></button>}
        <div ref={folder} className={styles.folder} data-near={near || undefined}>
          <svg viewBox="0 0 104 84" aria-hidden="true"><path d="M8 0h27c4 0 6 1 9 4l5 6h47c5 0 8 3 8 8v10H0V8c0-5 3-8 8-8Z" fill="#3f79b8" /><path d="M0 20h104v56c0 5-3 8-8 8H8c-5 0-8-3-8-8V20Z" fill="#6aa9e6" /></svg>
          {inside && <img src={icon} alt="" />}
          <span>Applications</span>
        </div>
      </div>
      <p className={styles.installed} role="status">{inside ? <>That is all it takes. Download Kage to do it for real. <button ref={back} type="button" onClick={() => put(false)}>Take it out again</button></> : 'Try it here: drag the icon across.'}</p>
    </div>
  );
}
