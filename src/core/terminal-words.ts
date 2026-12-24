const TERMINAL: readonly RegExp[] = [
  /\bkage (?:app|doctor|tunnel|setup|login|connector|config|start|stop|restart|update|logs|service|slack|run|link)\b/,
  /\bclaude (?:auth|setup-token|plugin)\b/,
  /\bsetup-token\b/,
  /\b(?:npm|npx|sudo|chmod|systemctl|launchctl|loginctl|apt|brew)\b/,
  /\bdocker (?:start|restart|logs|run|stop)\b/,
  /\bgit (?:fetch|pull|push|merge|status|ls-remote)\b/,
  /\bgh auth\b/,
  /\btailscale (?:up|serve|funnel)\b/,
  /\bkill \d/,
  /[Tt]erminal\b/,
  /\/waha\/|\.\/setup\.sh/,
  /(?:~|\.\.?)\/[\w.]/,
  /(?<![\w:/.])\/(?:Users|Applications|home|opt|usr|etc|tmp|var|private)\//,
  /[\w-]+\.(?:sh|json)\b/,
  /(?:^|\s)--[a-z]{3,}/,
]
const LINK = /\bhttps?:\/\/[^\s)]+/g

export const namesTerminal = (text: string) => TERMINAL.some(shape => shape.test(text.replace(LINK, ' ')))
