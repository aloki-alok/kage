type Cards = { full: { length: number }; done: { length: number }; lost: { length: number } };
type Chat = { loaded: boolean; items: number; cards: Cards; sending: boolean; text: string };

export const hasCards = ({ full, done, lost }: Cards) => full.length > 0 || done.length > 0 || lost.length > 0;

export const quietLine = ({ loaded, items, cards, sending, text }: Chat) => (loaded && !items && !sending && !hasCards(cards) ? text : undefined);
