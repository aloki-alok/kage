export type How = 'push' | 'pop' | 'none';
export type Role = 'top' | 'enter' | 'under' | 'back' | 'leaving';

export function stackLayers<Page>(top: Page, left: Page | undefined, how: How): { page: Page; role: Role }[] {
  if (left === undefined || how === 'none') return [{ page: top, role: 'top' }];
  if (how === 'push') return [{ page: left, role: 'under' }, { page: top, role: 'enter' }];
  return [{ page: top, role: 'back' }, { page: left, role: 'leaving' }];
}
