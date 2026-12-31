import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  Check, ChevronDown, ChevronsUp, Circle, CircleAlert, CircleCheck, CircleDashed,
  CircleDot, CircleSlash, Clock3, Minus, Search, UserRound, type LucideIcon,
} from 'lucide-react'
import { taskPriority, taskStatuses, type Task } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { ask } from '../AppDialog'
import { phaseName } from './Phase'
import { dateLabel, type TaskRow } from './taskListModel'

export function confirmCancel() {
  return ask({ title: '取消这条任务？', message: '保留任务记录，之后可恢复为待处理。', action: '确认取消任务', danger: true })
}

type MenuProps = {
  label: string
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  className?: string
  active?: boolean
  disabled?: boolean
}

export function TaskMenu({ label, trigger, className, active, children, disabled }: MenuProps) {
  const [open, show] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  function close() {
    show(false)
    button.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    const el = popup.current
    const anchor = button.current
    if (!open || !el || !anchor) return
    const box = anchor.getBoundingClientRect()
    el.style.left = Math.max(8, Math.min(box.left, innerWidth - el.offsetWidth - 10)) + 'px'
    el.style.top = (box.bottom + el.offsetHeight + 12 < innerHeight
      ? box.bottom + 5 : Math.max(8, box.top - el.offsetHeight - 5)) + 'px'
    el.querySelector<HTMLElement>('input, select, button:not(:disabled)')?.focus({ preventScroll: true })
    function outside(event: Event) {
      if (!el!.contains(event.target as Node) && !anchor!.contains(event.target as Node)) show(false)
    }
    const hide = () => show(false)
    const onScroll = (event: Event) => {
      // 筛选后列表会回到顶部，只有滚动容器包含触发按钮时才需要关闭菜单。
      if (event.target instanceof Node && event.target.contains(anchor)) hide()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', hide)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', hide)
    }
  }, [open])

  return <>
    <button ref={button} className={className} aria-label={label} title={label} disabled={disabled}
      aria-expanded={open} data-active={active} onClick={e => { e.stopPropagation(); show(!open) }}>
      {trigger}
    </button>
    {open && createPortal(<div className="task-pop" ref={popup} role="group" aria-label={label}
      onClick={e => e.stopPropagation()} onKeyDown={e => {
        if (e.key === 'Escape') { e.stopPropagation(); close() }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (!(e.target instanceof HTMLButtonElement)) return
          const options = [...e.currentTarget.querySelectorAll('button:not(:disabled)')] as HTMLButtonElement[]
          e.preventDefault()
          options[(options.indexOf(e.target) + options.length + (e.key === 'ArrowDown' ? 1 : -1)) % options.length]?.focus()
        }
      }}>{children(close)}</div>, document.body)}
  </>
}

const statusIcons: Record<string, LucideIcon> = {
  doing: CircleDot, running: CircleDot, review: Clock3, share: Clock3, done: CircleCheck, cancelled: CircleSlash,
  failed: CircleAlert, interrupted: CircleAlert, waiting: CircleDashed,
}
const rankIcons = { urgent: CircleAlert, high: ChevronsUp, normal: Minus, low: ChevronDown }
export function TaskState({ value }: { value: string }) {
  const Icon = statusIcons[value] ?? Circle
  return <span className="task-value" data-status={value}><Icon size={15} />{phaseName(value)}</span>
}
export function TaskRank({ value }: { value: Task['priority'] }) {
  if (!value) return <>—</>
  const Icon = rankIcons[value]
  return <span className="task-value" data-rank={value}><Icon size={15} />{taskPriority[value]}</span>
}

export const fields = { plan: '目标计划', assignee: '负责人', status: '状态', priority: '优先级', due: '截止日期' }
export type Field = keyof typeof fields
export type FieldProps = {
  row: TaskRow
  today: string
  person: (id: string) => string
  busy: boolean
  update: (row: TaskRow, patch: Partial<Task>) => void
}

export function Options({ field, row, person, select, batch }: Pick<FieldProps, 'row' | 'person'> & {
  batch?: TaskRow[]
  field: Field
  select: (value: string) => void
}) {
  const [query, search] = useState('')
  const people = useAppStore(s => s.work.people)
  const { task, project } = row
  const mixed = batch?.some(r => r.task[field] !== task[field])
  const current = mixed ? undefined : task[field] ?? ''
  if (field === 'due') return <form className="task-date-form" onSubmit={e => {
    e.preventDefault()
    select(String(new FormData(e.currentTarget).get('date')))
  }}>
    <input type="date" aria-label="选择截止日期" name="date" defaultValue={current ?? ''} />
    <button type="button" onClick={() => select('')}>清除日期</button>
    <button className="project-btn primary">确定</button>
  </form>
  const values: [string, ReactNode][] = []
  if (field === 'assignee') {
    values.push(['', '未指派'])
    for (const id of project.members ?? []) {
      if (batch?.some(r => !r.project.members?.includes(id))) continue
      if (!people?.some(p => p.id === id && p.disabled) && person(id).toLowerCase().includes(query.trim().toLowerCase()))
        values.push([id, person(id)])
    }
  } else if (field === 'plan') {
    for (const p of project.plans ?? []) values.push([p.id, p.title])
  } else if (field === 'status') {
    for (const value of taskStatuses(task)) {
      if (batch?.some(r => !taskStatuses(r.task).includes(value))) continue
      values.push([value, <TaskState value={value} />])
    }
  } else {
    for (const value of Object.keys(taskPriority).reverse()) values.push([value, <TaskRank value={value as Task['priority']} />])
  }
  return <>
    {field === 'assignee' && <label className="task-find"><Search size={14} />
      <input aria-label="搜索成员" placeholder="搜索成员" value={query} onChange={e => search(e.target.value)} /></label>}
    {!values.length && <strong>所选任务无共同可用状态</strong>}
    {values.map(([value, name]) => <button key={value} onClick={() => select(value)}
      aria-pressed={value === current} className="task-option">
      {name}{value === current && <Check size={14} />}</button>)}
  </>
}

export function TaskField({ field, row, today, person, busy, update, detail }: FieldProps & { field: Field; detail?: boolean }) {
  const { task, project } = row
  const value = field === 'status' ? <TaskState value={task.status} />
    : field === 'priority' ? <TaskRank value={task.priority} />
    : field === 'due' ? <time dateTime={task.due || undefined} data-late={row.late} data-today={row.remaining === 0}>
      {detail && task.due ? task.due + (row.late ? ' · ' + dateLabel(row, today) : '') : dateLabel(row, today)}</time>
    : field === 'assignee' ? <span className="task-owner-value">
      <i aria-hidden="true">{task.assignee ? Array.from(row.person)[0] : <UserRound size={13} />}</i>
      <span>{row.person}</span></span>
    : <span className="task-plan-value" title={row.plan}>{row.plan}</span>
  const hint = field === 'due' && task.due ? new Date(task.due + 'T00:00:00').toLocaleDateString('zh-CN',
    {dateStyle:'full'}) : field === 'assignee' ? row.person : ''
  if (!row.editable || (field === 'plan' && !project.plans?.some(p => p.id !== task.plan)))
    return <span title={hint || undefined} className="task-static">{value}</span>
  return <TaskMenu label={'修改' + fields[field] + (hint ? ' · ' + hint : '')} disabled={busy} trigger={value} className="task-cell">
    {close => <Options field={field} row={row} person={person} select={next => {
      close()
      if (next !== (task[field] ?? '')) update(row, { [field]: next || null })
    }} />}
  </TaskMenu>
}
