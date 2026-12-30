import type { TimelineItem } from '../shared/models/message'

export type ActivityBundle = {
  kind: 'activity'
  type: 'command' | 'search' | 'fileChange' | 'connector'
  items: TimelineItem[]
}

export type ReceiptBlock = {
  kind: 'receipt'
  item: TimelineItem
  label: string
  detail: string
  confirmed: boolean
  committedId?: string
}

type SurfaceBlock = ActivityBundle | ReceiptBlock | {
  kind: 'user' | 'commentary' | 'answer' | 'status'
  item: TimelineItem
}

const connectorPrefix = '已调用连接器 · '
const writePrefix = '本体写回回执 '
const verifyPrefix = '事务验证回执 '

function receiptBlock(item: TimelineItem, previous?: SurfaceBlock): ReceiptBlock {
  const dry = item.text.startsWith(verifyPrefix)
  const raw = item.text.slice((dry ? verifyPrefix : writePrefix).length)
  const block: ReceiptBlock = {
    kind: 'receipt', item, detail: raw, confirmed: false,
    label: dry ? '无法确认验证结果，请核对回执' : '无法确认写入结果，请刷新项目后核对',
  }
  try {
    const result = JSON.parse(raw)
    if (!result || typeof result !== 'object') return block
    block.detail = JSON.stringify(result, null, 2)
    if (result.error || result.success === false) {
      block.label = dry ? '事务验证失败' : '项目写入失败'
      return block
    }
    if (dry) {
      if (result.rolledBack === true && result.committed !== true) {
        block.confirmed = result.verified !== false
        const outcome = result.verified === true ? '事务验证通过' : result.verified === false ? '事务验证未通过' : '事务验证'
        block.label = outcome + ' · 已回滚 · 未写入业务数据'
      }
      return block
    }
    const expected = previous?.kind === 'user' && /^确认执行\s+(\S+)$/.exec(previous.item.text.trim())?.[1]
    const id = result.receipt
    if (typeof id !== 'string' || !id.trim() || (expected && expected !== id) ||
        result.committed === false || result.rolledBack === true) return block
    block.confirmed = true
    block.committedId = id
    block.label = '已写入项目'
    if (Array.isArray(result.changes) && result.changes.length) {
      const kinds = new Set(result.changes.map((change: { kind?: string } | null) => change?.kind))
      const type = kinds.size === 1 && kinds.has('Plan') ? '计划' : kinds.size === 1 && kinds.has('Task') ? '任务' : '变更'
      block.label += ' · ' + result.changes.length + ' 项' + type
    }
  } catch {
    // 不完整的历史回执仍可展开核对，不能据此标记预览已提交。
  }
  return block
}

function activityType(item: TimelineItem): ActivityBundle['type'] | undefined {
  if (item.kind === 'command') return /^搜索(?: · |$)/.test(item.title ?? '') ? 'search' : 'command'
  if (item.kind === 'fileChange') return 'fileChange'
  if (item.kind === 'status' && item.text.startsWith(connectorPrefix)) return 'connector'
}

export function commandText(command: string): string {
  const ps = /\b(?:powershell|pwsh)(?:\.exe)?["']?\s+(?:-NoProfile\s+)?-Command\s+([\s\S]+)$/i.exec(command)
  if (!ps) return command.trim()
  const inner = ps[1].trim()
  return inner.replace(/^(["'])([\s\S]+)\1$/, '$2')
}

export function activityLineLabel(item: TimelineItem, type: ActivityBundle['type']): string {
  if (type === 'connector') return item.text.slice(connectorPrefix.length)
  if (type === 'search') return item.title || '搜索'
  if (type === 'fileChange') return '编辑 ' + (item.paths.map(p => p.split(/[\\/]/).pop()).join(', ') || '文件')
  const command = commandText(item.title || '命令')
  if (item.running) return '正在运行 ' + command
  if (item.commandStatus === 'declined') return '已拒绝运行 ' + command
  if (item.commandStatus === 'interrupted') return '已停止运行 ' + command
  if (item.commandStatus === 'failed' || item.detail === 'failed') return '命令执行失败（' + command + '）'
  return (item.elapsedSeconds ? '已在 ' + item.elapsedSeconds + 's 内运行 ' : '已运行 ') + command
}

export function summarizeActivity({ type, items }: ActivityBundle): string {
  if (type === 'connector') return '已调用连接器 ' + items.length + ' 次'
  const running = items.some(item => item.running)
  if (type === 'search') return (running ? '正在搜索网络' : '搜索了网络') + (items.length > 1 ? ' ' + items.length + ' 次' : '')
  if (type === 'fileChange') {
    const count = items.reduce((sum, item) => sum + (item.paths.length || 1), 0)
    return (running ? '正在编辑 ' : '编辑了 ') + count + ' 个文件'
  }
  return (running ? '正在运行' : '已运行') + items.length + ' 条命令'
}

export function projectConversationSurface(messages: TimelineItem[]): SurfaceBlock[] {
  const rows: SurfaceBlock[] = []
  for (const item of messages) {
    if (item.kind === 'reasoning') continue
    const type = activityType(item)
    const last = rows.at(-1)
    if (type) {
      if (last?.kind === 'activity' && last.type === type) last.items.push(item)
      else rows.push({ kind: 'activity', type, items: [item] })
    } else if (item.kind === 'status' && (item.text.startsWith(writePrefix) || item.text.startsWith(verifyPrefix))) {
      rows.push(receiptBlock(item, last))
    } else if (item.kind === 'assistantText') {
      rows.push({ kind: !item.phase || item.phase === 'final_answer' ? 'answer' : 'commentary', item })
    } else {
      rows.push({ kind: item.kind === 'userText' ? 'user' : 'status', item })
    }
  }
  return rows
}
