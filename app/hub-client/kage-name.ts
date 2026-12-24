export const shownName = (name: string) => (!name || name === 'kage' ? 'Kage' : name);

export const logoName = (name: string) => name || 'kage';

export const titled = <S extends { pinned: { title: string } }>(sidebar: S, title: string): S => ({ ...sidebar, pinned: { ...sidebar.pinned, title } });
