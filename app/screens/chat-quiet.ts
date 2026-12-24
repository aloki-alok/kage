type Cards = { full: { length: number }; done: { length: number }; lost: { length: number } };
type Chat<T> = { loaded: boolean; items: number; cards: Cards; sending: boolean; text: T };

export const hasCards = ({ full, done, lost }: Cards) => full.length > 0 || done.length > 0 || lost.length > 0;

export const quietLine = <T,>({ loaded, items, cards, sending, text }: Chat<T>) => (loaded && !items && !sending && !hasCards(cards) ? text : undefined);
