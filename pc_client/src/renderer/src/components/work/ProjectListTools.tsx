import { useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react'
import './project-tasks.css'

type ToolbarProps = {
  kind: '任务' | '目标计划'
  groups: Record<string, unknown[]>
  scope: string
  setScope: (scope: string) => void
  query: string
  search: (value: string) => void
  children: ReactNode
}

export function ProjectToolbar({ kind, groups, scope, setScope, query, search, children }: ToolbarProps) {
  return (
    <header className="task-toolbar">
      <div className="task-scopes" role="group" aria-label={kind + '范围'}>
        {Object.entries(groups).map(([label, items]) => (
          <button key={label} aria-pressed={scope === label} onClick={() => setScope(label)}>
            {label} <span className={label === '已逾期' && items.length ? 'task-late-count' : undefined}>{items.length}</span>
          </button>
        ))}
      </div>
      <div className="task-tools-right">
        <label className="task-search">
          <Search size={15} />
          <input type="search" aria-label={'搜索项目' + kind} placeholder={'搜索' + kind + '或负责人'} value={query}
            onChange={e => search(e.target.value)} />
        </label>
        {children}
      </div>
    </header>
  )
}

export function Assignee({ name, assigned, mine }: { name: string; assigned: boolean; mine: boolean }) {
  const color = { '--hue': (name.codePointAt(0) ?? 0) * 137 % 360 } as CSSProperties
  return (
    <span className="task-person" title={name}>
      {assigned && <i aria-hidden="true" data-me={mine} style={color}>{Array.from(name)[0]}</i>}
      <span>{name}</span>
    </span>
  )
}

export function useDueSort() {
  const [order, sort] = useState<'none' | 'ascending' | 'descending'>('none')
  const Icon = order === 'ascending' ? ArrowUp : order === 'descending' ? ArrowDown : ArrowUpDown
  function compare(a?: string | null, b?: string | null) {
    if (!a || !b) return Number(!!b) - Number(!!a)
    return a.localeCompare(b) * (order === 'ascending' ? 1 : -1)
  }
  const heading = (
    <th scope="col" className="task-date" aria-sort={order}>
      <button onClick={() => sort(order === 'none' ? 'ascending' : order === 'ascending' ? 'descending' : 'none')}>
        截止日期<Icon size={13} />
      </button>
    </th>
  )
  return { heading, compare: order === 'none' ? undefined : compare }
}
