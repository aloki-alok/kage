type Shape = { name: string; shape: RegExp; loose?: RegExp; to?: string }

export const SHAPES: Shape[] = [
  { name: 'private key', shape: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, loose: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/, to: '[private key]' },
  { name: 'AWS access key', shape: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/, loose: /\b(AKIA|ASIA)[0-9A-Z]{16}/ },
  { name: 'Slack token', shape: /\b(xox[abposr]|xapp)-[\w-]{10,}/, loose: /\b(xox[abposr]|xapp)-[\w-]+/ },
  { name: 'GitHub token', shape: /\b(gh[pousr]_\w{20,}|github_pat_\w{20,})/ },
  { name: 'GitLab token', shape: /\bglpat-[\w-]{20,}/ },
  { name: 'Google API key', shape: /\bAIza[\w-]{35}/ },
  { name: 'API key', shape: /\bsk-(proj-|ant-)?[\w-]{20,}/ },
  { name: 'Stripe key', shape: /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}/ },
  { name: 'JSON web token', shape: /(?<![\w-])eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,}/ },
  { name: 'password in a URL', shape: /\b([a-z][a-z0-9+.-]{0,63}:\/\/)[^\s/:@'"`]*:(?![$<{*[])[^\s/@'"`]{3,}@/i, to: '$1[token]@' },
  { name: 'bearer token', shape: /\bBearer\s+(?=[\w.~+/=-]*\d)[\w.~+/=-]{16,}/i, loose: /\bBearer\s+[\w.~+/=-]{8,}/i, to: 'Bearer [token]' },
]

export const TOKEN_SHAPES: [RegExp, string][] = SHAPES.map(({ shape, loose = shape, to = '[token]' }) => [new RegExp(loose.source, `${loose.flags}g`), to])

const ASSIGNED = /\b(?=\w*(?:secret|token|password|passwd|api_?key))\w+["']?\s*[=:]\s*['"]?[^\s'"`]{12}/i

export const secretShape = (text: string): string | undefined => SHAPES.find(s => s.shape.test(text))?.name ?? (ASSIGNED.test(text) ? 'secret assignment' : undefined)
