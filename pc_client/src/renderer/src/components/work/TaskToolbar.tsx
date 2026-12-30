import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, Columns3, List, ListFilter, Plus, Search, SlidersHorizontal, X, Zap } from 'lucide-react'
import { taskPriority, type Project } from '@shared/models/project'
import { TaskMenu } from './TaskFields'
import { phaseName } from './Phase'
import { columnLabels, defaultLayout, groupLabels, inRange, planKey, ranges, sorts, type Column, type Criteria, type TaskRow, type View } from './taskListModel'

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

const labels = { project: '项目', plan: '目标计划', assignee: '负责人', status: '状态', priority: '优先级', due: '截止日期', dependencies: '前置任务' }
const dates = ['已逾期', '今天', '接下来 7 天', '更晚', '更早', '未设置日期']
const personalRanges = { open: '待完成', review: '待验收', done: '已完成' }

export function TaskToolbar({ project, rows, counts, me, view, change, create, quick, disabled }: Props) {
  const { range, filters, sort, reverse, density, board, columns, hidden } = view
  const available = columns.filter(c => project || c !== 'owner')
  function move(c: Column, offset: number) {
    const target = available[available.indexOf(c) + offset]
    change({ columns: columns.map(col => col === c ? target : col === target ? c : col) })
  }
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
    dependencies: new Map([['有', '有前置任务'], ['无', '无前置任务']]),
  }
  const fields: Criteria[] = project ? ['plan', 'assignee'] : ['project', 'plan']
  fields.push('status', 'priority', 'due', 'dependencies')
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
                  if (k === 'status' && val) patch.range = 'all'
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
        <TaskMenu label="排序" active={sort !== 'default'} trigger={<><ArrowUpDown size={15} /><span>排序</span></>}>
          {close => (Object.keys(sorts) as View['sort'][]).map(k => <button key={k} className="task-option"
            aria-pressed={sort === k} onClick={() => {
              change({ sort: k, reverse: k !== 'default' && k === sort && !reverse })
              close()
            }}>{sorts[k]}{sort === k && (k === 'default' ? <Check size={14}/> : reverse ? <ArrowDown size={14}/> : <ArrowUp size={14}/>)}</button>)}
        </TaskMenu>
        <button aria-label={board ? '切换到列表' : '切换到看板'} title={board ? '切换到列表 (V)' : '切换到看板 (V)'}
          onClick={() => change({board:!board})}>
          {board ? <List size={16}/> : <Columns3 size={16}/>}<span>{board ? '列表' : '看板'}</span>
        </button>
        <TaskMenu label="视图" active={view.group !== 'auto' || !!hidden.length} trigger={<><SlidersHorizontal size={15} /><span>视图</span></>}>
          {close => <div className="task-layout-menu">
            <label>列表分组<select aria-label="列表分组" value={view.group} disabled={board}
              onChange={e => change({group:e.target.value as View['group']})}>
              {Object.entries(groupLabels).filter(([k]) => k !== (project ? 'project' : 'assignee')).map(([k,v]) =>
                <option key={k} value={k}>{v}</option>)}
            </select></label>
            {board && <small>看板按任务状态分列</small>}
            <div className="task-ranks">
              {(['紧凑', '标准', '摘要'] as const).map(d => <button key={d} aria-pressed={density === d}
                onClick={() => { change({density:d}); close() }}>{d}</button>)}
            </div>
            <strong>显示字段与列表顺序</strong>
            {available.map((c,i) => {
              const label = c === 'context' && !project ? '所属项目' : columnLabels[c]
              return <div className="task-col-pref" key={c}>
                <label><input type="checkbox" checked={!hidden.includes(c)} onChange={e =>
                  change({hidden:e.target.checked ? hidden.filter(x => x !== c) : [...hidden,c]})}/>{label}</label>
                <button aria-label={'上移' + label} disabled={!i} onClick={() => move(c,-1)}><ArrowUp size={13}/></button>
                <button aria-label={'下移' + label} disabled={i === available.length - 1} onClick={() => move(c,1)}><ArrowDown size={13}/></button>
              </div>
            })}
            <footer><button onClick={() => change({...defaultLayout,board})}>恢复默认布局</button>
              <button className="project-btn primary" onClick={close}>完成</button></footer>
          </div>}
        </TaskMenu>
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
