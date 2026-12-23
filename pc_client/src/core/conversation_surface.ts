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
    if ((inner.startsWith("'") && inner.endsWith("'")) || (inner.startsWith('"') && inner.endsWith('"'))) {
      inner = inner.substring(1, inner.length - 1).trim()
    }
    if (inner) text = inner
  }
  if (text.length <= 88) return text
  return `${text.substring(0, 85)}…`
}

export function activityLineLabel(item: TimelineItem): string {
  if (item.kind === 'assistantText') return item.text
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
  if (parts.length === 0) return '工作过程'
  return parts.join('，')
}

export function buildActivityBundle(items: TimelineItem[]): ActivityBundle {
  const lines: ActivityLine[] = items.map((item) => ({
    id: item.id,
    label: activityLineLabel(item),
    kind: item.kind,
    paths: item.paths,
    detail: item.text.trim(),
    failed: (item.detail ?? '').toLowerCase().includes('fail') || (item.title ?? '').includes('失败'),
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
    // 未收到终稿时保留最新进展，其余步骤可展开查看。
    const latest = [...pending].reverse().find((entry) => entry.kind === 'assistantText')
    const history = pending.filter((entry) => entry !== latest)
    if (history.length)
      rows.push({
        kind: 'activity',
        item: null,
        activity: buildActivityBundle(history),
        leadingActivity: null,
      })
    if (latest) rows.push({ kind: 'commentary', item: latest, activity: null, leadingActivity: null })
    pending.length = 0
  }

  for (const item of messages) {
    if (item.kind === 'reasoning') continue
    if (item.kind === 'userText' || item.kind === 'status') {
      flush()
      rows.push({
        kind: item.kind === 'userText' ? 'user' : 'status',
        item,
        activity: null,
        leadingActivity: null,
      })
    } else if (item.kind === 'assistantText' && (!item.phase || item.phase === 'final_answer')) {
      rows.push({
        kind: 'answer',
        item,
        activity: null,
        leadingActivity: pending.length ? buildActivityBundle(pending) : null,
      })
      pending.length = 0
    } else {
      pending.push(item)
    }
  }
  flush()
  return rows
}
