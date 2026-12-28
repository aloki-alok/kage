export const keeping = <T>(next: T) => (was: T | undefined): T => (was !== undefined && JSON.stringify(was) === JSON.stringify(next) ? was : next);
