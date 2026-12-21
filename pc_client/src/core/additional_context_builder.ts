const untrustedNamePattern = /^[a-z][a-z0-9_]{0,63}$/

export type AdditionalContext = Record<string, Record<string, unknown>>

export function buildAdditionalContext(opts: {
  knowledgeBaseLabel?: string
  chatAttachments?: string
  untrustedSnippets?: Array<{ key: string; value: string }>
}): AdditionalContext {
  const context: AdditionalContext = {}
  const kb = opts.knowledgeBaseLabel?.trim()
  if (kb) context.knowledge_base = { kind: 'application', value: kb }
  const attachments = opts.chatAttachments?.trim()
  if (attachments) context.chat_attachments = { kind: 'application', value: attachments }

  for (const sn of opts.untrustedSnippets ?? []) {
    const key = sn.key.trim()
    if (!key) continue
    if (key.startsWith('kb_snippet_')) {
      throw new Error('禁止 kb_snippet_* additionalContext')
    }
    if (!untrustedNamePattern.test(key)) {
      throw new Error(`untrusted additional context name must match [a-z][a-z0-9_]{0,63}, got: ${key}`)
    }
    context[key] = { kind: 'untrusted', name: key, value: sn.value }
  }
  validateAdditionalContext(context)
  return context
}

export function validateAdditionalContext(context: AdditionalContext): void {
  for (const [key, value] of Object.entries(context)) {
    const kind = value.kind?.toString()
    const hasName = value.name != null && String(value.name).length > 0
    if (kind === 'application' && hasName) {
      throw new Error(`additional context name is only supported for untrusted context (key=${key})`)
    }
    if (kind === 'untrusted' && hasName && !untrustedNamePattern.test(String(value.name))) {
      throw new Error(`additional context name must match [a-z][a-z0-9_]{0,63} (key=${key})`)
    }
  }
}
