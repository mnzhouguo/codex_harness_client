import type { TimelineItem, TimelineKind } from '../shared/models/message'

export type SurfaceKind = 'user' | 'commentary' | 'answer' | 'activity' | 'status'

export type ActivityLine = {
  id: string
  label: string
  kind: TimelineKind
  paths: string[]
  detail: string
  failed: boolean
}

export type ActivityBundle = {
  items: TimelineItem[]
  label: string
  lines: ActivityLine[]
  running: boolean
  filePaths: string[]
}

export type SurfaceBlock = {
  kind: SurfaceKind
  item: TimelineItem | null
  activity: ActivityBundle | null
  leadingActivity: ActivityBundle | null
}

function isSearch(item: TimelineItem): boolean {
  const title = item.title ?? ''
  return title.startsWith('搜索') || title.toLowerCase().includes('search')
}

function isActivity(item: TimelineItem): boolean {
  return item.kind === 'command' || item.kind === 'fileChange' || item.kind === 'reasoning'
}

function isFinalAssistant(item: TimelineItem): boolean {
  const phase = item.phase
  return !phase || phase === 'final_answer'
}

function basename(path: string): string {
  const normalized = path.replaceAll('\\', '/')
  const index = normalized.lastIndexOf('/')
  return index < 0 ? path : normalized.substring(index + 1)
}

export function shortCommandLabel(command: string): string {
  let text = command.replace(/\s+/g, ' ').trim()
  const ps = /powershell(?:\.exe)?["']?\s+(?:-NoProfile\s+)?-Command\s+(.+)$/i.exec(text)
  if (ps) {
    let inner = (ps[1] ?? '').trim()
    if (
      (inner.startsWith("'") && inner.endsWith("'")) ||
      (inner.startsWith('"') && inner.endsWith('"'))
    ) {
      inner = inner.substring(1, inner.length - 1).trim()
    }
    if (inner) text = inner
  }
  if (text.length <= 88) return text
  return `${text.substring(0, 85)}…`
}

export function activityLineLabel(item: TimelineItem): string {
  if (item.kind === 'command') return shortCommandLabel(item.title ?? '命令')
  if (item.kind === 'fileChange') {
    if (item.paths.length === 0) return '编辑文件'
    const names = item.paths.map(basename).join(', ')
    return names.length <= 72 ? `编辑 ${names}` : `编辑 ${names.substring(0, 69)}…`
  }
  return ''
}

export function summarizeActivity(entries: TimelineItem[]): string {
  let files = 0
  let commands = 0
  let searches = 0
  for (const entry of entries) {
    if (entry.kind === 'fileChange') files += entry.paths.length === 0 ? 1 : entry.paths.length
    else if (entry.kind === 'command') {
      if (isSearch(entry)) searches += 1
      else commands += 1
    }
  }
  const parts: string[] = []
  if (files > 0) parts.push(`编辑了 ${files} 个文件`)
  if (commands > 0) parts.push(`执行了 ${commands} 个命令`)
  if (searches > 0) parts.push(searches === 1 ? '搜索了网络' : `搜索了网络 ${searches} 次`)
  if (parts.length === 0) return entries.some((e) => e.running) ? '正在工作' : '已完成工作'
  return parts.join('，')
}

export function buildActivityBundle(items: TimelineItem[]): ActivityBundle {
  const lines: ActivityLine[] = items
    .filter((item) => item.kind === 'command' || item.kind === 'fileChange')
    .map((item) => ({
      id: item.id,
      label: activityLineLabel(item),
      kind: item.kind,
      paths: item.paths,
      detail: item.text.trim(),
      failed:
        (item.detail ?? '').toLowerCase().includes('fail') || (item.title ?? '').includes('失败'),
    }))
  return {
    items: [...items],
    label: summarizeActivity(items),
    lines,
    running: items.some((e) => e.running),
    filePaths: items.flatMap((item) => (item.kind === 'fileChange' ? item.paths : [])),
  }
}

export function projectConversationSurface(messages: TimelineItem[]): SurfaceBlock[] {
  const rows: SurfaceBlock[] = []
  const pending: TimelineItem[] = []

  const flush = () => {
    if (pending.length === 0) return
    rows.push({
      kind: 'activity',
      item: null,
      activity: buildActivityBundle(pending),
      leadingActivity: null,
    })
    pending.length = 0
  }

  for (const item of messages) {
    if (isActivity(item)) {
      pending.push(item)
      continue
    }
    if (item.kind === 'userText') {
      flush()
      rows.push({ kind: 'user', item, activity: null, leadingActivity: null })
    } else if (item.kind === 'assistantText') {
      const phase = item.phase
      if (phase === 'commentary' || phase === 'partial_answer') {
        flush()
        rows.push({ kind: 'commentary', item, activity: null, leadingActivity: null })
      } else if (isFinalAssistant(item) && pending.length > 0) {
        rows.push({
          kind: 'answer',
          item,
          activity: null,
          leadingActivity: buildActivityBundle(pending),
        })
        pending.length = 0
      } else {
        flush()
        rows.push({ kind: 'answer', item, activity: null, leadingActivity: null })
      }
    } else if (item.kind === 'status') {
      flush()
      rows.push({ kind: 'status', item, activity: null, leadingActivity: null })
    }
  }
  flush()
  return rows
}
