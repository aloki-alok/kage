import { createContext } from 'react';

export const SheetBack = createContext<((close: () => void) => () => void) | undefined>(undefined);
