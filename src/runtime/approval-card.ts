const CARD_MAX = 2500

export function approvalCardText(c: { tool: string; where: string; description: string; preview: string }) {
  const cut = c.preview.length > CARD_MAX ? `${c.preview.slice(0, CARD_MAX)}\n... ${c.preview.length - CARD_MAX} more chars NOT shown. Deny unless you checked it in the terminal.` : c.preview
  return `*Approve?* ${c.tool.replace(/^mcp__(.+__)?/, '').replaceAll('_', ' ')} · ${c.where}${c.description ? `\n${c.description}` : ''}\n\`\`\`${cut}\`\`\`\nReply \`yes\` or \`no\` in this thread`
}
