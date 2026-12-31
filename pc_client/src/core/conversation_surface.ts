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

export type UserBlock = { kind: 'user'; item: TimelineItem; label: string }
export type SurfaceBlock = ActivityBundle | ReceiptBlock | UserBlock | {
  kind: 'commentary' | 'answer' | 'status'
  item: TimelineItem
}

const connectorPrefix = '已调用连接器 · '
const writePrefix = '本体写回回执 '
const verifyPrefix = '事务验证回执 '

// 只转换紧邻真实回执的操作消息。保留原文供核对回执和搜索。
export function promptLabel(item: TimelineItem, next?: TimelineItem): string {
  if (next?.kind !== 'status') return item.text
  const match = /^(确认执行|确认物理删除|验证回滚)\s+[\da-f-]{36}$/i.exec(item.text.trim())
  if (match?.[1] === '确认物理删除' && next.text.startsWith(writePrefix)) return '已确认永久删除旧需求表'
  if (match?.[1] === '确认执行' && next.text.startsWith(writePrefix)) return '确认写入项目'
  if (match?.[1] === '验证回滚' && next.text.startsWith(verifyPrefix)) return '验证并回滚'
  return item.text
}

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
    const expected = previous?.kind === 'user' && /^(?:确认执行|确认物理删除)\s+(\S+)$/.exec(previous.item.text.trim())?.[1]
    const id = result.receipt
    if (typeof id !== 'string' || !id.trim() || (expected && expected !== id) ||
        result.committed === false || result.rolledBack === true) return block
    const physical = previous?.kind === 'user' && previous.item.text.startsWith('确认物理删除 ')
    if (physical && result.verified !== true) return block
    block.confirmed = true
    block.committedId = id
    if (physical) {
      block.label = '四张旧需求表已物理删除并核验'
      return block
    }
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
  if (item.commandStatus === 'declined') return '已拒绝执行 ' + command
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
    if (count === 1) return running ? '正在编辑一个文件' : '已编辑一个文件'
    return (running ? '正在编辑 ' : '已编辑 ') + count + ' 个文件'
  }
  if (running) return '正在执行 ' + items.length + ' 条命令'
  return items.length === 1 ? '已运行一条命令' : '已运行' + items.length + ' 条命令'
}

export function projectConversationSurface(messages: TimelineItem[]): SurfaceBlock[] {
  const rows: SurfaceBlock[] = []
  for (const [index, item] of messages.entries()) {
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
    } else if (item.kind === 'userText') {
      rows.push({ kind: 'user', item, label: promptLabel(item, messages[index + 1]) })
    } else {
      rows.push({ kind: 'status', item })
    }
  }
  return rows
}

export function durationLabel(seconds: number): string {
  if (seconds < 1) return '用时不到 1秒'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return '用时 ' + [hours && hours + '小时', minutes && minutes + '分钟', seconds % 60 && seconds % 60 + '秒']
    .filter(Boolean).join(' ')
}

export type TurnProgress = { kind: 'progress'; steps: SurfaceBlock[]; label?: string }

// 只折叠最终答复前的执行过程，用户追问、错误、操作预览和回执保持独立。
export function groupTurnProgress(blocks: SurfaceBlock[], running: boolean) {
  const rows: (SurfaceBlock | TurnProgress)[] = []
  for (const [index, block] of blocks.entries()) {
    const last = rows.at(-1)
    if (block.kind === 'commentary' || block.kind === 'activity' ||
        (block.kind === 'status' && block.item.text.startsWith('已加载技能 · '))) {
      if (last?.kind === 'progress') last.steps.push(block)
      else rows.push({ kind: 'progress', steps: [block] })
      continue
    }
    if (last?.kind === 'progress' && block.kind === 'answer' && !block.item.running && block.item.text.trim()) {
      const seconds = block.item.elapsedSeconds
      if (seconds != null) last.label = durationLabel(seconds)
      else if (blocks[index + 1]?.kind === 'user' || (!running && index === blocks.length - 1)) last.label = '执行过程'
    }
    rows.push(block)
  }
  return rows
}
