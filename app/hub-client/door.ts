const OWN = ['127.0.0.1', 'localhost', '[::1]'];

export const throughDoor = typeof location !== 'undefined' && (!(OWN.includes(location.hostname) || location.hostname.endsWith('.localhost')) || new URLSearchParams(location.search).has('door'));
