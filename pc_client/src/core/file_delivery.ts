import type { TimelineItem } from '../shared/models/message'
import { FileOpenResolver, parseCitations } from './file_citation'

export type DeliverySource = 'fileChange' | 'citation' | 'documentEdit' | 'userOpen'

export type DeliveredFile = {
  path: string
  source: DeliverySource
  line?: number
  purpose?: string
  basename: string
}

function basenameOf(path: string): string {
  const n = path.replaceAll('\\', '/')
  const i = n.lastIndexOf('/')
  return i < 0 ? path : n.substring(i + 1)
}

function rank(source: DeliverySource): number {
  if (source === 'fileChange') return 0
  if (source === 'documentEdit') return 1
  if (source === 'citation') return 2
  return 3
}

export function collectDeliveredFiles(
  messages: TimelineItem[],
  cwd = '',
  userOpenedPath?: string,
): DeliveredFile[] {
  const resolver = new FileOpenResolver(cwd)
  const byPath = new Map<string, DeliveredFile>()

  const put = (file: Omit<DeliveredFile, 'basename'>) => {
    const resolved = resolver.resolve(file.path) ?? file.path
    const key = resolved.toLowerCase()
    const prev = byPath.get(key)
    if (!prev) {
      byPath.set(key, { ...file, path: resolved, basename: basenameOf(resolved) })
      return
    }
    byPath.set(key, {
      path: prev.path,
      source: rank(file.source) <= rank(prev.source) ? file.source : prev.source,
      line: file.line ?? prev.line,
      purpose: file.purpose ?? prev.purpose,
      basename: prev.basename,
    })
  }

  for (const item of messages) {
    if (item.kind === 'fileChange') {
      for (const path of item.paths) put({ path, source: 'fileChange' })
    }
    if (item.kind === 'command') {
      const blob = `${item.title}\n${item.text}`
      for (const match of blob.matchAll(/Update File:\s*([^\s]+)/g)) {
        put({ path: match[1], source: 'fileChange' })
      }
      for (const match of blob.matchAll(/^[AM]\s+(\S+\.[A-Za-z][A-Za-z0-9]{0,11})\s*$/gm)) {
        put({ path: match[1], source: 'fileChange' })
      }
    }
    if (item.kind === 'assistantText') {
      for (const c of parseCitations(item.text)) {
        put({ path: c.path, source: 'citation', line: c.line, purpose: c.purpose })
      }
      for (const edit of item.edits ?? []) {
        put({ path: edit.path, source: 'documentEdit', line: edit.line ?? undefined })
      }
    }
  }

  if (userOpenedPath?.trim()) put({ path: userOpenedPath, source: 'userOpen' })

  return [...byPath.values()].sort((a, b) => {
    const r = rank(a.source) - rank(b.source)
    if (r !== 0) return r
    return a.basename.toLowerCase().localeCompare(b.basename.toLowerCase())
  })
}
