import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, FolderClosed } from 'lucide-react'
import type { Entry } from './library'

function ConversationFiles({ rows, render }: { rows: Entry[]; render: (row: Entry) => ReactNode }) {
  const [open, toggle] = useState(true)
  const [all, expand] = useState(false)
  const Arrow = open ? ChevronDown : ChevronRight
  return (
    <div className="lib-task">
      <button aria-expanded={open} className="lib-branch" onClick={() => toggle(!open)}>
        <Arrow size={13} />
        <span>{rows[0].location}</span>
      </button>
      {open && rows.slice(0, all ? undefined : 5).map(render)}
      {open && rows.length > 5 && (
        <button className="lib-more" onClick={() => expand(!all)}>
          {all ? '收起' : '查看更多 (' + (rows.length - 5) + ')'}
          <ChevronDown size={13} />
        </button>
      )}
    </div>
  )
}

export function TaskGroups({ rows, render }: { rows: Entry[]; render: (row: Entry) => ReactNode }) {
  const [open, toggle] = useState(true)
  const groups = new Map<string, Entry[]>()
  for (const row of rows) {
    const id = row.output!.conversation
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(row)
  }
  const Arrow = open ? ChevronDown : ChevronRight
  return (
    <>
      <button className="lib-branch root" aria-expanded={open} onClick={() => toggle(!open)}>
        <Arrow size={13} />
        <FolderClosed size={18} fill="#38a8ff" color="#38a8ff" />
        最近任务
      </button>
      {open && [...groups].map(([id, list]) => <ConversationFiles key={id} rows={list} render={render} />)}
    </>
  )
}
