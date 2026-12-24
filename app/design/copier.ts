import { createContext } from 'react';

export const Copier = createContext<((text: string) => Promise<boolean>) | undefined>(undefined);
