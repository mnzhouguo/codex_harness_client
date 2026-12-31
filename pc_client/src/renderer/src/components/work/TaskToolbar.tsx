import { SortMenu, WorkViewTools } from './WorkViewTools'
import { aiStates } from './taskExecution'
import { ChevronDown, ListFilter, Plus, Search, X, Zap } from 'lucide-react'
import { taskPriority, type Project } from '@shared/models/project'
import { TaskMenu } from './TaskFields'
import { phaseName } from './Phase'
import { columnLabels, defaultLayout, groupLabels, inRange, planKey, ranges, sorts, type Criteria, type TaskRow, type View } from './taskListModel'

type Props = {
  project?: Project
  rows: TaskRow[]
  counts: TaskRow[]
  me?: string
  view: View
  change: (patch: Partial<View>) => void
  create?: () => void
  quick?: () => void
  disabled?: boolean
}

const labels = { ai:'AI 进度', project: '项目', plan: '目标计划', assignee: '负责人', status: '状态', priority: '优先级', due: '截止日期', dependencies: '前置任务' }
const dates = ['已逾期', '今天', '接下来 7 天', '更晚', '更早', '未设置日期']
const personalRanges = { open: '待完成', review: '待验收', done: '已完成' }

export function TaskToolbar({ project, rows, counts, me, view, change, create, quick, disabled }: Props) {
  const { range, filters, sort, reverse } = view
  const projects = project ? [project] : [...new Set(rows.map(r => r.project))]
  const plans = projects.flatMap(p => (p.plans ?? []).map(plan =>
    [planKey(p, plan.id), project ? plan.title : p.title + ' · ' + plan.title] as const))
  const options: Record<Criteria, Map<string, string>> = {
    project: new Map(projects.map(p => [p.id, p.title])),
    plan: new Map(plans),
    assignee: new Map(rows.map(r => [r.task.assignee ?? '-', r.person])),
    status: new Map(rows.map(r => [phaseName(r.task.status), phaseName(r.task.status)])),
    priority: new Map(Object.entries(taskPriority)),
    due: new Map(dates.map(d => [d, d])),
    ai: new Map(aiStates.map(s => [s,s])),
    dependencies: new Map([['等待','前置未完成'],['有', '有前置任务'], ['无', '无前置任务']]),
  }
  const fields: Criteria[] = project ? ['plan', 'assignee'] : ['project', 'plan']
  fields.push('status', 'priority', 'due', 'dependencies', 'ai')
  const active = fields.filter(k => filters[k])
  const ranks = filters.priority?.split(',').filter(Boolean) ?? []
  const count = (r: View['range']) => counts.filter(row => inRange(row, r, !project)).length
  const base = counts.filter(row => inRange(row, range, !project))
  const late = counts.filter(r => r.late).length
  function pick(next: View['range']) {
    change({ range: next, late: false, filters: { ...filters, status: '' } })
  }
  const scopes: View['range'][] = project ? ['open', 'all', 'done', 'cancelled'] : ['all', 'cancelled', 'archived']
  const rangeMenu = <TaskMenu label="任务范围" active={!!project || scopes.includes(range)} className="task-scope"
    trigger={<>{project || scopes.includes(range) ? <>{ranges[range]} <small>{count(range)}</small></> : '更多'}<ChevronDown size={13} /></>}>
    {close => scopes.map(r => <button key={r} className="task-option" aria-pressed={range === r}
      onClick={() => { pick(r); close() }}>{ranges[r]}<small>{count(r)}</small></button>)}
  </TaskMenu>
  return <>
    <header className="tasks-toolbar">
      <div className="tasks-scopes">
        {project ? <>
          {rangeMenu}
          <button aria-pressed={view.mine} onClick={() => change({ mine: !view.mine })}>
            我负责的 <small>{base.filter(r => r.task.assignee === me).length}</small></button>
          <button aria-pressed={view.late} onClick={() => change({ late: !view.late,
            range: view.late || range === 'all' ? range : 'open' })}>
            已逾期 <small data-late={!!late}>{late}</small></button>
        </> : <>
          {(Object.keys(personalRanges) as (keyof typeof personalRanges)[]).map(r =>
            <button key={r} aria-pressed={range === r} onClick={() => pick(r)}>{personalRanges[r]} <small>{count(r)}</small></button>)}
          {rangeMenu}
        </>}
      </div>
      <div className="tasks-actions">
        <label className="task-find"><Search size={15} />
          <input type="search" aria-label={project ? '搜索项目任务' : '搜索任务'} value={view.query}
            placeholder="搜索任务" onChange={e => change({query:e.target.value})} />
        </label>
        <TaskMenu label="筛选" active={!!active.length} trigger={<><ListFilter size={16} /><span>筛选</span>{!!active.length && <small>{active.length}</small>}</>}>
          {close => <div className="task-filters-menu">
            <strong>筛选任务</strong>
            {fields.map(k => k === 'priority' ?
              <div key={k} className="task-ranks" role="group" aria-label="按优先级筛选">
                <span>优先级</span>
                {[...options.priority].reverse().map(([value, title]) => <button key={value} aria-pressed={ranks.includes(value)}
                  onClick={() => {
                    const selected = ranks.includes(value) ? ranks.filter(r => r !== value) : [...ranks, value]
                    change({filters:{ ...filters, priority: selected.join(',') }})
                  }}>{title}</button>)}
              </div>
              : <label key={k}>{labels[k]}
              <select aria-label={'按' + labels[k] + '筛选'} value={filters[k] ?? ''}
                onChange={e => {
                  const val = e.target.value
                  const patch: Partial<View> = { filters: { ...filters, [k]: val } }
                  if ((k === 'status' || k === 'ai') && val) patch.range = 'all'
                  if (k === 'due') patch.late = false
                  change(patch)
                }}>
                <option value="">全部</option>
                {[...options[k]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>)}
            <footer><button onClick={() => change({ filters: {}, mine: false, late: false })}>清除条件</button>
              <button className="project-btn primary" onClick={close}>完成</button></footer>
          </div>}
        </TaskMenu>
        <SortMenu labels={sorts} sort={sort} reverse={reverse} change={change}/>
        <WorkViewTools view={view} defaults={defaultLayout} change={change}
          groups={{...groupLabels,[project ? 'project' : 'assignee']:undefined}}
          labels={project ? columnLabels : {...columnLabels,context:'所属项目',owner:undefined}}/>
        {quick && <button aria-label="快捷创建" title="快捷创建 (N)" className="task-quick-add" disabled={disabled}
          onClick={quick}><Zap size={15}/>{!create && <span>快捷创建</span>}</button>}
        {create && <button className="project-btn primary" aria-label="新建任务" title="新建任务 (C)" disabled={disabled}
          onClick={create}><Plus size={15}/>新建任务</button>}
      </div>
    </header>
    {!!active.length && <div className="task-chips">
      {active.map(k => <button key={k} onClick={() => change({filters: {...filters, [k]: ''}})}>
        <span>{labels[k]} · {k === 'priority' ? ranks.map(r => options.priority.get(r)).join('、') : options[k].get(filters[k]!) ?? '已不可用'}</span><X size={13}/></button>)}
      <button onClick={() => change({filters:{}, mine:false, late:false, query:''})}>清除全部</button>
    </div>}
  </>
}
