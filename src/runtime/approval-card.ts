const CARD_MAX = 2500

type Card = { tool: string; where: string; description: string; preview: string }

export function approvalCardBody(c: Omit<Card, 'tool'>) {
  const cut = c.preview.length > CARD_MAX ? `${c.preview.slice(0, CARD_MAX)}\n... ${c.preview.length - CARD_MAX} more chars NOT shown. Deny unless you checked it in the terminal.` : c.preview
  return `${c.where}${c.description ? `\n${c.description}` : ''}\n\`\`\`${cut}\`\`\``
}

export function approvalCardText(c: Card) {
  return `*Approve?* ${c.tool.replace(/^mcp__(.+__)?/, '').replaceAll('_', ' ')} · ${approvalCardBody(c)}\nReply \`yes\` or \`no\` in this thread`
}
