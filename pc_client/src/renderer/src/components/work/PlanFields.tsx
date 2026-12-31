import { useState } from 'react'
import { Check, ChevronDown, CircleCheck, CircleDashed, CircleDot, CirclePause, Clock3, Search, X } from 'lucide-react'
import type { Plan, Project } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { TaskMenu } from './TaskFields'
import { TaskCheck, useBatchSave, type Batch } from './TaskBatch'
import { columnKeys, planColumns, savePlan, stages, type PlanRow } from './planModel'

const icons = { todo:CircleDashed, doing:CircleDot, review:Clock3, done:CircleCheck, paused:CirclePause }
export function PlanStage({ stage }: {stage:Plan['stage']}) {
  const Icon = icons[stage]
  return <span className="task-value" data-status={stage}><Icon size={15}/>{stages[stage]}</span>
}

type Field = 'status' | 'owner' | 'due'
const names = {status:'stage',owner:'assignee',due:'due'} as const
export type PlanTools = {
  project:Project
  person:(id:string) => string
  busy:boolean
  update:(row:PlanRow,fields:Partial<Plan>) => void
}

function Choices({ field, project, person, current, choose }: Pick<PlanTools,'project'|'person'> & {
  field:Field
  current?:string
  choose:(id:string,label:string) => void
}) {
  const people = useAppStore(s => s.work.people)
  const [query, search] = useState('')
  if (field === 'due') return <form className="task-date-form" onSubmit={e => {
    e.preventDefault()
    const date = String(new FormData(e.currentTarget).get('date'))
    choose(date,date || '未设置')
  }}>
    <input type="date" name="date" aria-label="选择截止日期" defaultValue={current}/>
    <button type="button" onClick={() => choose('','未设置')}>清除日期</button>
    <button className="project-btn primary">确定</button>
  </form>
  if (field === 'status') return columnKeys.map(stage =>
    <button key={stage} className="task-option" aria-pressed={current === stage} onClick={() => choose(stage,stages[stage])}>
      <PlanStage stage={stage}/>{stage === current && <Check size={14}/>}
    </button>)
  return <>
    <label className="task-find"><Search size={14}/><input aria-label="搜索成员" placeholder="搜索成员"
      value={query} onChange={e => search(e.target.value)}/></label>
    {['',...(project.members ?? [])].filter(id => !id || (!people?.some(p => p.id === id && p.disabled) &&
      person(id).toLowerCase().includes(query.trim().toLowerCase()))).map(id =>
      <button key={id} className="task-option" aria-pressed={current === id}
        onClick={() => choose(id,id ? person(id) : '未指派')}>
        {id ? person(id) : '未指派'}{id === current && <Check size={14}/>}
      </button>)}
  </>
}

export function PlanField({row,field,tools}:{row:PlanRow;field:Field;tools:PlanTools}) {
  const {plan} = row
  const current = plan[names[field]] ?? ''
  const value = field === 'status' ? <PlanStage stage={plan.stage}/> : field === 'due'
    ? <time data-late={row.late} dateTime={plan.due || undefined} title={row.late ? '已逾期' : undefined}>{plan.due || '—'}</time>
    : <span className="task-owner-value" title={row.owner}>
        {plan.assignee && <i aria-hidden="true">{Array.from(row.owner)[0]}</i>}<span>{row.owner}</span>
      </span>
  if (!row.editable) return <span className="task-static">{value}</span>
  return <TaskMenu trigger={value} className="task-cell" disabled={tools.busy}
    label={'修改计划' + planColumns[field] + ' · ' + row.title}>
    {close => <Choices {...tools} field={field} current={current} choose={value => {
      close()
      if (value !== current) tools.update(row,{[names[field]]:value || null})
    }}/>}
  </TaskMenu>
}

export function PlanBatch({ batch, tools, run, report }: {
  batch:Batch<PlanRow>
  tools:PlanTools
  run:(action:()=>Promise<void>) => Promise<void>
  report:(notice:string) => void
}) {
  const {selected,setKeys} = batch
  const {save,dialog} = useBatchSave<PlanRow>('目标计划',setKeys,report)
  if (dialog) return dialog
  if (!selected.length) return null
  return <div className="task-batch" role="group" aria-label="批量操作">
    <TaskCheck kind="目标计划" batch={batch} busy={tools.busy}/>
    <strong>已选 {selected.length} 项</strong>
    {(['status','owner','due'] as const).map(field => {
      const key = names[field]
      const first = selected[0].plan[key] ?? ''
      const same = selected.every(r => (r.plan[key] ?? '') === first)
      return <TaskMenu key={field} label={'批量修改' + planColumns[field]} disabled={tools.busy}
        trigger={<>{planColumns[field]}<ChevronDown size={12}/></>}>
        {close => <Choices {...tools} field={field} current={same ? first : undefined} choose={(value,label) => {
          close()
          const changed = selected.filter(r => (r.plan[key] ?? '') !== value)
          void run(() => save(changed,planColumns[field],label,row =>
            savePlan(tools.project,{[key]:value || null},row.plan)))
        }}/>}
      </TaskMenu>
    })}
    <button aria-label="取消选择" disabled={tools.busy} onClick={batch.clear}><X size={15}/></button>
  </div>
}
