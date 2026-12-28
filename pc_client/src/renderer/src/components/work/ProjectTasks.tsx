import { useEffect, useState } from 'react'
import {
  ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, ListChecks, ListFilter, Plus, Search, X,
} from 'lucide-react'
import { canManageProject, taskPriority, type Project, type Task } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { Phase, phaseName } from './Phase'
import { TaskDialog } from './TaskDialog'
import './project-tasks.css'

type Props = {
  project: Project
  startChat: (task: string) => void
  person: (id: string) => string
  filter: string
  focusId: string | null
  onFilter: (id: string) => void
  onPlans: () => void
}

export function ProjectTasks({ project, startChat, person, filter, focusId, onFilter, onPlans }: Props) {
  const { me, error: offline } = useAppStore(s => s.work)
  const manage = canManageProject(project, me) && !offline
  const [editor, edit] = useState<{ task?: Task }>()
  const [scope, setScope] = useState('全部任务')
  const [query, search] = useState('')
  const [status, setStatus] = useState('')
  const [order, sort] = useState<'none' | 'ascending' | 'descending'>('none')
  const { tasks = [], plans = [] } = project
  const planNames = new Map(plans.map(plan => [plan.id, plan.title]))
  const selected = planNames.has(filter) ? filter : ''
  const today = new Date().toLocaleDateString('sv-SE')
  const term = query.trim().toLowerCase()
  const states = [...new Set(tasks.map(t => phaseName(t.status)))]
  const stage = states.includes(status) ? status : ''
  const rows = tasks.map(task => ({
    task,
    name: task.assignee ? person(task.assignee) : '未指派',
    plan: task.rev == null ? '流程步骤' : planNames.get(task.plan ?? '') ?? '—',
    late: !!task.due && task.due < today && !['done', 'cancelled'].includes(task.status),
  })).filter(({ task, name, plan }) =>
    (!selected || task.plan === selected) && (!stage || phaseName(task.status) === stage) &&
    (!term || [task.title, name, plan].some(text => text.toLowerCase().includes(term))),
  )
  const groups = {
    全部任务: rows,
    我负责的: rows.filter(({ task }) => !!me && task.assignee === me),
    已逾期: rows.filter(row => row.late),
  }
  const shown = groups[scope as keyof typeof groups]
  if (order !== 'none') shown.sort(({ task: a }, { task: b }) => {
    if (!a.due || !b.due) return Number(!!b.due) - Number(!!a.due)
    return a.due.localeCompare(b.due) * (order === 'ascending' ? 1 : -1)
  })
  const SortIcon = order === 'ascending' ? ArrowUp : order === 'descending' ? ArrowDown : ArrowUpDown
  useEffect(() => {
    if (!focusId) return
    const el = document.getElementById('task-' + focusId)
    el?.querySelector('button')?.focus({ preventScroll: true })
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [focusId])

  function resetFilters(plan = '') {
    setScope('全部任务')
    search('')
    setStatus('')
    onFilter(plan)
  }

  const empty = !tasks.length || (selected && !tasks.some(t => t.plan === selected) && !term && !stage && scope === '全部任务')
  return (
    <section className="project-tasks" aria-label="项目任务">
      <h2 className="sr-only">项目任务</h2>
      <header className="task-toolbar">
        <div className="task-scopes" role="group" aria-label="任务范围">
          {Object.entries(groups).map(([label, items]) => (
            <button key={label} aria-pressed={scope === label} onClick={() => setScope(label)}>
              {label} <span>{items.length}</span>
            </button>
          ))}
        </div>
        <div className="task-tools-right">
          <label className="task-search">
            <Search size={15} />
            <input type="search" aria-label="搜索项目任务" placeholder="搜索任务或负责人" value={query}
              onChange={e => search(e.target.value)} />
          </label>
          {!!plans.length && <label className="task-picker" data-active={!!selected}>
            <ListFilter size={15} />
            <select aria-label="按计划筛选" value={selected} title={planNames.get(selected)}
              onChange={e => onFilter(e.target.value)}>
              <option value="">全部计划</option>
              {plans.map(plan => <option key={plan.id} value={plan.id}>{plan.title}</option>)}
            </select>
            <ChevronDown size={14} />
          </label>}
          {manage && (plans.length
            ? <button className="project-btn primary" onClick={() => edit({})}><Plus size={16} />新建任务</button>
            : <button className="project-btn" onClick={onPlans}>前往计划<ChevronRight size={15} /></button>)}
        </div>
      </header>
      {offline ? <p role="status">项目刷新失败，请联网后刷新项目。</p>
        : !manage ? <p role="status">{project.phase === 'archived' ? '项目已归档，任务仅供查看。' : '仅项目管理人员可维护任务。'}</p>
        : !plans.length && !!tasks.length && <p role="status">当前展示流程步骤。请先创建项目计划，再添加独立任务。</p>}

      {!empty && <div className="task-grid">
        <table aria-label="任务列表">
          <colgroup>
            <col /><col className="task-plan" /><col className="task-owner" /><col className="task-state" />
            <col className="task-rank" /><col className="task-date" /><col className="task-arrow" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">任务名称</th>
              <th scope="col" className="task-plan">关联计划</th>
              <th scope="col">负责人</th>
              <th scope="col">
                <label className="task-picker" data-active={!!stage}>
                  <select aria-label="按状态筛选" value={stage} onChange={e => setStatus(e.target.value)}>
                    <option value="">{stage ? '全部状态' : '状态'}</option>
                    {states.map(value => <option key={value}>{value}</option>)}
                  </select>
                  <ChevronDown size={13} />
                </label>
              </th>
              <th scope="col" className="task-rank">优先级</th>
              <th scope="col" className="task-date" aria-sort={order}>
                <button onClick={() => sort(order === 'none' ? 'ascending' : order === 'ascending' ? 'descending' : 'none')}>
                  截止日期<SortIcon size={13} />
                </button>
              </th>
              <th aria-label="查看" />
            </tr>
          </thead>
          <tbody>
            {shown.map(({ task: t, plan, name, late }) => (
              <tr key={t.id} id={'task-' + t.id} aria-current={focusId === t.id ? 'true' : undefined}
                onClick={() => edit({ task: t })}>
                <th scope="row">
                  <button title={t.title}><span>{t.title}</span></button>
                  <small className="task-subtitle">{plan}</small>
                </th>
                <td className="task-plan" title={plan}>{plan}</td>
                <td>
                  <span className="task-person" title={name}>
                    {t.assignee && <i aria-hidden="true" data-me={t.assignee === me}>{Array.from(name)[0]}</i>}
                    <span>{name}</span>
                  </span>
                </td>
                <td><Phase value={t.status} /></td>
                <td className="task-rank">
                  {t.priority ? <span className="task-priority" data-priority={t.priority}>
                    <i aria-hidden="true" />{taskPriority[t.priority]}
                  </span> : '—'}
                </td>
                <td className="task-date">{t.due
                  ? <time dateTime={t.due} data-late={late}>{late && <span className="sr-only">逾期 </span>}{t.due}</time>
                  : '—'}</td>
                <td><ChevronRight aria-hidden="true" size={15} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <div className="project-empty" role="status">
          <span><Search size={22} /></span>
          <strong>没有符合条件的任务</strong>
          <button className="project-btn" onClick={() => resetFilters()}><X size={14} />清除筛选</button>
        </div>}
      </div>}
      {empty && <div className="project-empty">
        <span><ListChecks size={25} /></span>
        <strong>{selected ? '此计划还没有任务' : '暂无项目任务'}</strong>
        {manage && <p>{!plans.length ? '请先在「计划」中创建项目计划，再为它添加任务。'
          : '新建任务，安排负责人、工期和验收标准。'}</p>}
      </div>}
      {editor && <TaskDialog project={project} task={editor.task} person={person} planId={selected}
        startChat={startChat} onClose={saved => {
          if (saved && !editor.task) resetFilters(selected && saved)
          else if (selected && saved) onFilter(saved)
          edit(undefined)
        }} />}
    </section>
  )
}
