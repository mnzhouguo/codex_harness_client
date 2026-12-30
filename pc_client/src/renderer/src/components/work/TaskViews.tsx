import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, MessageSquarePlus } from 'lucide-react'
import { TaskCheck, type Batch } from './TaskBatch'
import { TaskField, TaskState, type FieldProps } from './TaskFields'
import { useNewTasks } from './ProjectAlert'
import { canMove, columnLabels, type Column, type TaskGroup, type TaskRow, type View } from './taskListModel'

type Props = Omit<FieldProps, 'row'> & {
  view: View
  change: (patch: Partial<View>) => void
  groups: TaskGroup[]
  personal: boolean
  hidePlan: boolean
  selected?: string
  open: (row: TaskRow) => void
  chat: (row: TaskRow) => void
  batch: Batch
}

function Name({ row, summary }: { row: TaskRow; summary: boolean }) {
  const unread = useNewTasks(row.project.id)
  const { task } = row
  return <>
    <button className="task-name" title={task.title} aria-label={task.title}>
      {unread?.includes(task.id) && <i className="task-unread" title="新任务"/>}{task.title}
    </button>
    {summary && <small>{task.description?.trim() || task.criteria}</small>}
  </>
}

function Chat({ row, chat, busy }: Pick<Props, 'chat' | 'busy'> & { row: TaskRow }) {
  return row.chat && <button title="发起任务对话" aria-label={'发起任务对话 · ' + row.task.title}
    className="task-quick-chat" disabled={busy} onClick={e => { e.stopPropagation(); chat(row) }}>
    <MessageSquarePlus size={16}/></button>
}

function Cell({ column, personal, ...props }: FieldProps & { column: Column; personal: boolean }) {
  if (column === 'context' && personal)
    return <span className="task-plan-value" title={props.row.project.title}>{props.row.project.title}</span>
  return <TaskField field={column === 'owner' ? 'assignee' : column === 'context' ? 'plan' : column} {...props}/>
}

function Header({ column, personal, view, change }: Pick<Props, 'personal' | 'view' | 'change'> & { column: Column }) {
  const label = column === 'context' && personal ? '所属项目' : columnLabels[column]
  const SortIcon = view.sort !== 'due' ? ArrowUpDown : view.reverse ? ArrowUp : ArrowDown
  const sort = view.sort !== 'due' ? 'none' : view.reverse ? 'descending' : 'ascending'
  function resize(width?: number) {
    const widths = {...view.widths}
    if (width) widths[column] = width
    else delete widths[column]
    change({widths})
  }
  return <th scope="col" className={'tl-' + column} aria-sort={column === 'due' ? sort : undefined}>
    {column === 'due' ? <button onClick={() => change({sort:'due', reverse:view.sort === 'due' && !view.reverse})}>
      {label}<SortIcon size={13}/></button> : label}
    <span className="task-col-grip" title="拖动调宽，双击还原"
      onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const box = e.currentTarget.parentElement!.getBoundingClientRect()
        resize(Math.max(column === 'priority' ? 72 : 100, Math.min(320, Math.round(box.right - e.clientX))))
      }} onDoubleClick={() => resize()}/>
  </th>
}

export function TaskViews({ view, change, groups, personal, hidePlan, selected, open, chat, batch, ...tools }: Props) {
  const [drag, dragging] = useState<TaskRow>()
  const [over, hover] = useState('')
  const table = useRef<HTMLTableElement>(null)
  const [width, measure] = useState(960)
  useLayoutEffect(() => {
    const area = table.current?.parentElement
    if (!area || !window.ResizeObserver) return
    const resize = () => {
      if (area.clientWidth > 0) measure(area.clientWidth)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(area)
    return () => observer.disconnect()
  }, [view.board])
  const columns = view.columns.filter(c => !view.hidden.includes(c) &&
    !(c === 'context' && (hidePlan || (!view.board && width <= 740))) &&
    !(c === 'owner' && (personal || (!view.board && width <= 600))))
  const size = (ratio: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(width * ratio)))
  const widths = {
    context: width <= 850 ? 112 : size(.17,128,275), owner: size(.12,98,178),
    status: width <= 740 ? 97 : size(.11,108,145), priority: width <= 740 ? 67 : size(.09,76,130),
    due: width <= 740 ? 113 : size(.11,119,146), ...view.widths,
  }
  const minWidth = columns.reduce((w,c) => w + widths[c], (batch.enabled ? 65 : 36) + 110)
  const summary = view.density === '摘要'
  const check = (row?: TaskRow) => batch.enabled && (!row || row.editable) &&
    <TaskCheck batch={batch} row={row} busy={tools.busy}/>
  const props = (row: TaskRow) => ({
    'aria-current': row.key === selected || undefined,
    'data-checked': batch.picked.has(row.key),
    'data-status': row.task.status,
    onClick: () => open(row),
  })
  function endDrag() { dragging(undefined); hover('') }
  if (view.board) return <div className="task-board" role="region" aria-label="任务看板">
    {groups.map(({key,items}) => {
      const allowed = drag && !tools.busy && canMove(drag,key)
      if (key === 'cancelled' && !items.length && !allowed) return null
      return <section key={key} className="task-lane" data-lane={key} data-allowed={allowed}
        data-over={over === key} onDragOver={e => {
          if (!allowed) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          hover(key)
        }} onDragLeave={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) hover('')
        }} onDrop={e => {
          e.preventDefault()
          endDrag()
          if (allowed && drag) tools.update(drag,{status:key})
        }}>
        <header><TaskState value={key}/><small>{items.length}</small></header>
        <div className="task-cards">
          {items.map(row => <article className="task-card" key={row.key} {...props(row)}
            draggable={row.editable && !tools.busy} data-dragging={drag?.key === row.key}
            onDragStart={e => {
              if (!row.editable || tools.busy) { e.preventDefault(); return }
              e.dataTransfer.setData('application/x-task',row.key)
              e.dataTransfer.effectAllowed = 'move'
              dragging(row)
            }} onDragEnd={endDrag}>
            <div className="task-card-name">{check(row)}<Name row={row} summary={summary}/></div>
            <div className="task-card-context">
              {columns.includes('context') && <Cell column="context" row={row} personal={personal} {...tools}/>}
              <Chat row={row} chat={chat} busy={tools.busy}/>
            </div>
            <div className="task-card-info">
              {columns.filter(c => c !== 'context' && c !== 'status').map(c =>
                <Cell key={c} column={c} row={row} personal={personal} {...tools}/>)}
            </div>
          </article>)}
          {!items.length && <span className="task-lane-empty">{allowed ? '拖到这里' : '暂无任务'}</span>}
        </div>
      </section>
    })}
  </div>
  return <table ref={table} style={{minWidth}} aria-label="任务列表" data-checks={batch.enabled}>
    <colgroup>
      {batch.enabled && <col className="tl-check"/>}
      <col/>
      {columns.map(c => <col key={c} className={'tl-' + c} style={{width:widths[c]}}/>)}
      <col className="tl-action"/>
    </colgroup>
    <thead><tr>
      {batch.enabled && <th className="tl-check">{check()}</th>}
      <th scope="col" className="tl-name">任务名称</th>
      {columns.map(c => <Header key={c} column={c} view={view} change={change} personal={personal}/>)}
      <th aria-label="任务对话"/>
    </tr></thead>
    {groups.map(({key,name,items}) => {
      const collapsed = view.collapsed.includes(key)
      return <tbody key={key}>
        {name && <tr className="tasks-group"><th scope="rowgroup" colSpan={columns.length + (batch.enabled ? 3 : 2)}>
          <button aria-label={name + " " + items.length} aria-expanded={!collapsed} onClick={() => change({
            collapsed: collapsed ? view.collapsed.filter(n => n !== key) : [...view.collapsed, key],
          })}>
            {collapsed ? <ChevronRight size={14}/> : <ChevronDown size={14}/>}
            <span data-late={name === '已逾期'}>{name}</span><small>{items.length}</small>
          </button></th></tr>}
        {!collapsed && items.map(row =>
          <tr key={row.key + ':' + row.task.rev} className="tasks-row" {...props(row)}>
            {batch.enabled && <td className="tl-check">{check(row)}</td>}
            <th scope="row"><Name row={row} summary={summary}/></th>
            {columns.map(c => <td key={c} className={'tl-' + c}>
              <Cell column={c} row={row} personal={personal} {...tools}/></td>)}
            <td><Chat row={row} chat={chat} busy={tools.busy}/></td>
          </tr>)}
      </tbody>
    })}
  </table>
}
