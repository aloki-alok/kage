import { getJson, postJson } from './fetch.ts';

export const alertDoor = {
  async key() {
    const { status, body } = { body: undefined, ...await getJson('/api/alerts') };
    const key = status === 200 && typeof body === 'object' && body !== null && 'key' in body ? body.key : undefined;
    return typeof key === 'string' ? key : undefined;
  },
  join: async (address: object) => (await postJson('/api/alerts', address)).status === 200,
};
