import { throughDoor } from './door.ts';

export const computerName = (own: string, door: boolean) => (door ? 'your computer' : own);
export const there = (own: 'this Mac' | 'this computer') => computerName(own, throughDoor);
