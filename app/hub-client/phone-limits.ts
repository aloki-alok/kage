import type { ManageVerb } from './manage.ts';

const COMPUTER_VERBS: readonly ManageVerb[] = ['delete', 'run'];

export const phoneVerbs = (verbs: readonly ManageVerb[]) => verbs.filter(verb => !COMPUTER_VERBS.includes(verb));
