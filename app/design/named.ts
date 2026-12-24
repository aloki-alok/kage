import { createContext, useContext } from 'react';

export const Named = createContext('Kage');

export const useName = () => useContext(Named);
