const untrustedNamePattern = /^[a-z][a-z0-9_]{0,63}$/

export type AdditionalContext = Record<string, Record<string, unknown>>

export function buildAdditionalContext(opts: {
  interactiveReply?: boolean
  knowledgeBaseLabel?: string
  chatAttachments?: string
  untrustedSnippets?: Array<{ key: string; value: string }>
}): AdditionalContext {
  const context: AdditionalContext = {}
  if (opts.interactiveReply) {
    context.reply_format = {
      kind: 'application',
      value: [
        '日常问题直接回答，遵循用户指定格式。按需选择可视化，勿补造数据。',
        '客户端支持 GFM 表格（首列标签，数值同列同单位）。按时间排列的指标可看趋势，调用阶段、起始偏移和耗时（毫秒）可看瀑布图。逐项测试结果可按状态筛选，用户要求逐项核对时保留通过、失败和跳过等所有记录。',
        '接口样例可用 json 围栏查看字段树。支持任务清单和 diff 围栏。',
        '架构、时序、实体关系、状态流转和项目排期可在回复中用 mermaid 围栏展示，流程图复杂节点名称加双引号。',
        '仅需交互试算时可用 calc 围栏，内容为 JSON，例如 {"人数":[10,1,50,"人"],"费用":["人数","*",30,"元"]}。输入为[默认值,最小值,最大值,单位]，结果为[已定义名称或数字,四则运算符 + - * /,已定义名称或数字,单位]。说明假设，试算不支持脚本。',
      ].join(''),
    }
  }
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
