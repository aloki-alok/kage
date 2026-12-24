type Press = { key: string; shiftKey: boolean; composing: boolean };

export const sendsOnEnter = ({ key, shiftKey, composing }: Press, touch: boolean) => key === 'Enter' && !shiftKey && !composing && !touch;
