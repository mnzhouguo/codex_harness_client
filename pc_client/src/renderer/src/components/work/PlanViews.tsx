import { useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, LoaderCircle, Plus } from 'lucide-react'
import type { Plan } from '@shared/models/project'
import { TaskCheck, type Batch } from './TaskBatch'
import { PlanField, PlanStage, type PlanTools } from './PlanFields'
import { ColumnGrip, useTableWidth } from './WorkViewTools'
import type { ShowTasks } from './PlanPanel'
import { groupPlans, planColumns, stages, type PlanColumn, type PlanRow, type PlanView } from './planModel'

type Props = {
  tools: PlanTools
  groups: ReturnType<typeof groupPlans>
  batch: Batch<PlanRow>
  view: PlanView
  change:(patch:Partial<PlanView>)=>void
  onTasks:ShowTasks
  selected?:string
  open:(r:PlanRow)=>void
  create?:(stage:Plan['stage'])=>void
  moving?:Plan
  fallback:boolean
}

function Progress({ row, busy, onTasks, moving }: {row:PlanRow; busy:boolean; onTasks:ShowTasks; moving?:Plan}) {
  const {done,total,tasks,plan} = row
  const detail = '已完成 ' + done + ' / ' + total + (tasks.length > total ? '，另有 ' + (tasks.length-total) + ' 个已取消' : '')
  return <button className="plan-tasks" aria-label={'查看「' + plan.title + '」的任务'} aria-description={detail}
    disabled={busy} title={detail} onClick={e => { e.stopPropagation(); onTasks(plan.id) }}>
    {total ? <>
      <span className="activity-meter" aria-hidden="true"><i style={{width:(100 * done / total) + '%'}}/></span>
      <span>{done} / {total}</span>
    </> : tasks.length ? '任务已取消' : '关联任务 0'}
    {moving?.id === plan.id ? <LoaderCircle size={13} className="animate-spin"/> : <ChevronRight size={14}/>}
  </button>
}

function Signals({row}:{row:PlanRow}) {
  if (!row.overdue && !row.review && !row.attention && !row.running) return null
  return <div className="plan-signals">
    {!!row.overdue && <span data-late>逾期 {row.overdue}</span>}
    {!!row.review && <span>待验收 {row.review}</span>}
    {!!row.attention && <span title="本机 AI 等待审批或回答的任务" data-attention>AI 待处理 {row.attention}</span>}
    {!!row.running && <span title="本机 AI 运行中的任务">AI 运行 {row.running}</span>}
  </div>
}

export function PlanViews({tools,groups,batch,view,change,onTasks,selected,open,create,moving,fallback}:Props) {
  const {board,hidden,sort,reverse,density,collapsed} = view
  const {table,width} = useTableWidth(board)
  const [drag, pick] = useState<PlanRow>()
  const [target, highlight] = useState('')
  const columns = view.columns.filter(c => !hidden.includes(c) && !(c === 'progress' && fallback) &&
    (board || !(c === 'owner' && width < 620)))
  function end() { pick(undefined); highlight('') }
  const check = (row?:PlanRow) => batch.enabled && (!row || row.editable) &&
    <TaskCheck kind="目标计划" row={row} batch={batch} busy={tools.busy}/>
  const cell = (r:PlanRow, c:PlanColumn) => c === 'progress'
    ? <Progress row={r} busy={tools.busy} onTasks={onTasks} moving={moving}/>
    : <PlanField row={r} field={c} tools={tools}/>
  const attrs = (r:PlanRow) => ({
    'aria-current':selected === r.key || undefined,
    'data-checked':batch.picked.has(r.key),
    onClick:() => open(r),
  })
  if (board) return <div className="task-board project-board" role="region" aria-label="目标计划看板">
    {groups.map(({key,items}) => {
      const stage = key as Plan['stage']
      const allowed = !!drag && !tools.busy && stage !== 'paused' && drag.plan.stage !== stage
      return <section className="task-lane plan-lane" data-stage={stage} key={stage} data-target={target === key}
        data-over={target === key} data-allowed={allowed}
        onDragOver={e => {if (allowed) { e.preventDefault(); highlight(key) }}}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) highlight(old => old === key ? '' : old) }}
        onDrop={e => {
          e.preventDefault()
          end()
          if (allowed && drag) tools.update(drag,{stage})
        }}>
        <header>
          <PlanStage stage={stage}/><small>{items.length}</small>
          {create && stage !== 'paused' && <button className="plan-add" title={'新建' + stages[stage] + '目标计划'}
            disabled={tools.busy} onClick={() => create(stage)}><Plus size={16}/></button>}
        </header>
        <div className="task-cards">
          {items.map(r => <article key={r.key} className="task-card plan-item" {...attrs(r)} data-dragging={drag?.key === r.key}
            draggable={r.editable && !tools.busy} onDragStart={e => {
              if (!r.editable || tools.busy) { e.preventDefault(); return }
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('application/x-plan',r.key)
              pick(r)
            }} onDragEnd={end}>
            <div className="task-card-name">{check(r)}
              <button className="task-name" title={r.title}>{r.title}</button>
            </div>
            {density !== '紧凑' && <span className="plan-description">{r.plan.description}</span>}
            <div className="task-card-info">
              {columns.filter(c => c !== 'progress' && c !== 'status').map(c => <PlanField key={c} row={r} field={c} tools={tools}/>)}
            </div>
            <Signals row={r}/>
            {columns.includes('progress') && cell(r,'progress')}
          </article>)}
          {!items.length && <span className="task-lane-empty">暂无计划</span>}
        </div>
      </section>
    })}
  </div>
  const widths = {owner:Math.max(110,Math.min(180,width*.14)),status:100,due:110,
    progress:Math.max(103,Math.min(210,width*.21)),...view.widths}
  const minWidth = columns.reduce((w,c) => w + widths[c], (batch.enabled ? 29 : 0) + 104)
  const Icon = sort !== 'due' ? ArrowUpDown : reverse ? ArrowDown : ArrowUp
  const order = sort !== 'due' ? 'none' : reverse ? 'descending' : 'ascending'
  return <table ref={table} className="plan-list" data-checks={batch.enabled} aria-label={fallback ? '任务列表' : '目标计划列表'} style={{minWidth}}>
    <colgroup>
      {batch.enabled && <col className="tl-check"/>}
      <col/>{columns.map(c => <col key={c} style={{width:widths[c]}}/>)}
    </colgroup>
    <thead><tr>
      {batch.enabled && <th className="tl-check">{check()}</th>}
      <th scope="col">{fallback ? '任务名称' : '目标计划名称'}</th>
      {columns.map(c => <th scope="col" key={c} aria-sort={c === 'due' ? order : undefined}>
        {c === 'due' ? <button onClick={() => change({sort:order === 'descending' ? 'default' : 'due',reverse:order === 'ascending'})}>
          截止日期<Icon size={13}/></button> : planColumns[c]}
        <ColumnGrip column={c} widths={view.widths} resize={widths => change({widths})}/>
      </th>)}
    </tr></thead>
    {groups.map(({key,name,items}) => <tbody key={key}>
      {name && <tr className="tasks-group"><th scope="rowgroup" colSpan={columns.length+(batch.enabled ? 2 : 1)}>
        <button aria-expanded={!collapsed.includes(key)} onClick={() => change({
          collapsed:collapsed.includes(key) ? collapsed.filter(s => s !== key) : [...collapsed,key],
        })}>{collapsed.includes(key) ? <ChevronRight size={14}/> : <ChevronDown size={14}/>}{name} <small>{items.length}</small></button>
      </th></tr>}
      {!collapsed.includes(key) && items.map(r => <tr key={r.key} className="tasks-row" {...attrs(r)}>
        {batch.enabled && <td className="tl-check">{check(r)}</td>}
        <th scope="row"><button className="task-name" title={r.title}>{r.title}</button>
          {density === '摘要' && <small>{r.plan.description}</small>}
        </th>
        {columns.map(c => <td key={c}>{cell(r,c)}</td>)}
      </tr>)}
    </tbody>)}
  </table>
}
