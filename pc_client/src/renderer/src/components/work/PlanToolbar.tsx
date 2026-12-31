import { ListFilter, Plus, Search, X, Zap } from 'lucide-react'
import { TaskMenu } from './TaskFields'
import { SortMenu, WorkViewTools } from './WorkViewTools'
import { planColumns, planFilters, planGroups, planLayout, planSorts, stages, type PlanRow, type PlanView } from './planModel'

type Props = {
  view:PlanView
  rows:PlanRow[]
  counts:PlanRow[]
  me?:string
  change:(patch:Partial<PlanView>)=>void
  create?:(quick:boolean)=>void
  busy:boolean
  fallback:boolean
}

const labels = {status:'状态',owner:'负责人',progress:'任务进度'}
export function PlanToolbar({view, rows, counts, me, change, create, busy, fallback}:Props) {
  const kind = fallback ? '任务' : '目标计划'
  const {query,mine,late} = view
  const fields = (Object.keys(labels) as (keyof typeof labels)[]).filter(c => !fallback || c !== 'progress')
  const active = fields.filter(c => view[c])
  const options = {
    status:new Map(Object.entries(stages)),
    owner:new Map(rows.map(r => [r.plan.assignee ?? '-',r.owner])),
    progress:new Map(['无有效任务','全部完成','未全部完成','有逾期任务','有待验收任务','AI 待处理','AI 运行中'].map(s => [s,s])),
  }
  return <>
    <header className="tasks-toolbar">
      <div className="tasks-scopes" role="group" aria-label={kind + '范围'}>
        <button aria-pressed={!mine && !late} onClick={() => change({mine:false,late:false})}>
          全部{kind} <small>{counts.length}</small></button>
        <button aria-pressed={mine} onClick={() => change({mine:!mine})}>
          我负责的 <small>{counts.filter(r => r.plan.assignee === me).length}</small></button>
        <button aria-pressed={late} onClick={() => change({late:!late})}>
          已逾期 <small data-late={counts.some(r => r.late)}>{counts.filter(r => r.late).length}</small></button>
      </div>
      <div className="tasks-actions">
        <label className="task-find"><Search size={15}/>
          <input type="search" aria-label={'搜索项目' + kind} placeholder={fallback ? '搜索任务' : '搜索计划'}
            value={query} onChange={e => change({query:e.target.value})}/>
        </label>
        <TaskMenu label="筛选" active={!!active.length} trigger={<><ListFilter size={16}/><span>筛选</span></>}>
          {close => <div className="task-filters-menu">
            <strong>筛选{kind}</strong>
            {fields.map(c => <label key={c}>{labels[c]}
              <select aria-label={'按' + labels[c] + '筛选'} value={view[c]} onChange={e => change({[c]:e.target.value})}>
                <option value="">全部</option>
                {[...options[c]].map(([key,name]) => <option key={key} value={key}>{name}</option>)}
              </select>
            </label>)}
            <footer><button onClick={() => change({...planFilters,query})}>清除条件</button>
              <button className="project-btn primary" onClick={close}>完成</button></footer>
          </div>}
        </TaskMenu>
        <SortMenu labels={planSorts} sort={view.sort} reverse={view.reverse} change={change}/>
        <WorkViewTools view={view} defaults={planLayout} change={change}
          groups={fallback ? {...planGroups,progress:undefined} : planGroups}
          labels={fallback ? {...planColumns,progress:undefined} : planColumns}/>
        {create && <>
          <button className="task-quick-add" disabled={busy} title="快捷创建目标计划 (N)" aria-label="快捷创建目标计划" onClick={() => create(true)}>
            <Zap size={15}/></button>
          <button className="project-btn primary" disabled={busy} onClick={() => create(false)}>
            <Plus size={15}/>新建目标计划</button>
        </>}
      </div>
    </header>
    {!!active.length && <div className="task-chips">
      {active.map(c => <button key={c} onClick={() => change({[c]:''})}>
        <span>{labels[c]} · {options[c].get(view[c]) ?? '已不可用'}</span><X size={13}/></button>)}
      <button onClick={() => change(planFilters)}>清除全部</button>
    </div>}
  </>
}
