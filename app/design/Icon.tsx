const paths = {
  search: <><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></>,
  edit: <path d="M11 2.5 13.5 5 6 12.5H3.5V10z" />,
  panel: <><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M10 3v10" /></>,
  plus: <path d="M8 3v10M3 8h10" />,
  send: <path d="M8 13V3M4 7l4-4 4 4" />,
  stop: <rect x="4.5" y="4.5" width="7" height="7" rx="1" fill="currentColor" stroke="none" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  back: <path d="M10 3.5 5.5 8l4.5 4.5" />,
  next: <path d="m6 3.5 4.5 4.5L6 12.5" />,
  file: <><path d="M4 2.5h5L12 5.5v8H4z" /><path d="M9 2.5v3h3" /></>,
  more: <><circle cx="3.5" cy="8" r="0.6" /><circle cx="8" cy="8" r="0.6" /><circle cx="12.5" cy="8" r="0.6" /></>,
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[name]}
    </svg>
  );
}
