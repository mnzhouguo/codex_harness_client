import type { DocumentEdit } from './document_edit'

export type QueuedMessage = { id: string; text: string }
export type QueueChange =
  | { kind: 'add'; text: string }
  | { kind: 'remove'; id: string }
  | { kind: 'move'; id: string; to: number }

export type TimelineKind =
  | 'userText'
  | 'assistantText'
  | 'reasoning'
  | 'command'
  | 'fileChange'
  | 'status'

export type TimelineItem = {
  id: string
  kind: TimelineKind
  createdAt: string
  text: string
  title?: string
  detail?: string
  paths: string[]
  running: boolean
  elapsedSeconds?: number
  commandStatus?: 'failed' | 'declined' | 'interrupted'
  exitCode?: number
  bookmarked?: boolean
  feedback: number
  phase?: string
  edits: DocumentEdit[]
  progress: string
}

export function createTimelineItem(
  partial: Partial<TimelineItem> & Pick<TimelineItem, 'id' | 'kind'>,
): TimelineItem {
  return {
    createdAt: new Date().toISOString(),
    text: '',
    paths: [],
    running: false,
    feedback: 0,
    edits: [],
    progress: '正在准备请求',
    ...partial,
  }
}

export function lastMessage(items: TimelineItem[], match: (item: TimelineItem) => unknown) {
  for (let i = items.length - 1; i >= 0; i--) if (match(items[i])) return items[i]
}
