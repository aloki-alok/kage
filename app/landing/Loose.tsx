import { useEffect, useRef, type ReactNode } from 'react';
import { throwable } from './throwable.ts';

const REST = 34;

export function Loose({ children, className, round = 18 }: { children: ReactNode; className?: string | undefined; round?: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => (box.current ? throwable(box.current, { rest: REST }).stop : undefined), []);
  return <div ref={box} className={className} data-loose data-cast={REST} data-round={round}>{children}</div>;
}
