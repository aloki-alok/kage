import { ICONS, type IconName } from './icons.ts';

const SOLID: ReadonlySet<IconName> = new Set(['play', 'stop']);

type IconProps = { name: IconName; size?: number; solid?: boolean; label?: string; className?: string | undefined };

export function Icon({ name, size = 16, solid = SOLID.has(name), label, className }: IconProps) {
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={solid ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={size < 16 ? 2 : 1.75} strokeLinecap="round" strokeLinejoin="round" data-icon={name} {...a11y}>
      <path d={ICONS[name]} />
    </svg>
  );
}
