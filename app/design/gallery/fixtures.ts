type Row = { title: string; meta: string };

export const longTitle = 'Find out why the dialer dropped about thirty percent of Tuesday afternoon calls across every carrier, compare it with the last four Tuesdays, and draft a short note for the team that says what we change before next week';

export const manyChats: Row[] = Array.from({ length: 500 }, (_, i) => ({
  title: `Chat ${i + 1}: follow up on ticket ${4100 + i}`,
  meta: `${(i % 23) + 1}d`,
}));
