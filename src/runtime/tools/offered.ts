const NEEDS_SLACK = new Set(['edit_message', 'delete_message', 'send_file', 'make_canvas', 'edit_canvas', 'message_people', 'post_as_owner', 'post_as_kage', 'follow_thread', 'slack_search', 'slack_read'])

export const offered = (slack: boolean) => (tool: { name: string }) => slack || !NEEDS_SLACK.has(tool.name)
