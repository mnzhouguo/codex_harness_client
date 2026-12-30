import { readTask, useNewTasks } from './ProjectAlert'
import { useEffect, useState } from 'react'
import {
  ChevronDown, ChevronRight, ListChecks, ListFilter, Plus, Search, Target, X,
} from 'lucide-react'
import { canManageProject, taskPriority, type Project, type Task } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { Phase, phaseName } from './Phase'
import { TaskDialog } from './TaskDialog'
import { Assignee, ProjectToolbar, useDueSort } from './ProjectListTools'

type Props = {
  onReturn?: () => void
  project: Project
  startChat: (task: string) => void
  person: (id: string) => string
  filter: string
  focusId: string | null
  onFilter: (id: string) => void
  onPlans: () => void
}

export function ProjectTasks({ onReturn, project, startChat, person, filter, focusId, onFilter, onPlans }: Props) {
  const { me, error: offline } = useAppStore(s => s.work)
  const unread = useNewTasks(project.id)
  const manage = canManageProject(project, me) && !offline
  const [editor, edit] = useState<{ task?: Task } | undefined>(() => {
    const task = onReturn && project.tasks?.find(t => t.id === focusId)
    return task && { task }
  })
  const [scope, setScope] = useState('全部任务')
  const [query, search] = useState('')
  const [status, setStatus] = useState('')
  const { heading, compare } = useDueSort()
  const { tasks = [], plans = [] } = project
  const planNames = new Map(plans.map(plan => [plan.id, plan.title]))
  const selected = planNames.has(filter) ? filter : ''
  const singlePlan = plans.length === 1 && tasks.every(t => t.rev != null && t.plan === plans[0].id)
  const planTitle = singlePlan ? plans[0].title : planNames.get(selected)
  const planTasks = selected ? tasks.filter(t => t.plan === selected) : tasks
  const active = planTasks.filter(t => t.status !== 'cancelled')
  const done = active.filter(t => t.status === 'done').length
  const Icon = planTitle ? Target : ListChecks
  const today = Date.parse(new Date().toLocaleDateString('sv-SE'))
  const term = query.trim().toLowerCase()
  const states = [...new Set(tasks.map(t => phaseName(t.status)))]
  const stage = states.includes(status) ? status : ''
  const rows = planTasks.map(task => {
    const plan = task.rev == null ? '流程步骤' : planNames.get(task.plan ?? '')
    const overdueDays = task.due && !['done', 'cancelled'].includes(task.status)
      ? (today - Date.parse(task.due)) / 86_400_000 : 0
    return {
      task, plan, overdueDays,
      name: task.assignee ? person(task.assignee) : '未指派',
      subtitle: planTitle ? task.description?.trim() || task.criteria : plan,
    }
  }).filter(({ task, name, plan }) =>
    (!stage || phaseName(task.status) === stage) &&
    (!term || [task.title, name, plan].some(text => text?.toLowerCase().includes(term))),
  )
  const groups = {
    全部任务: rows,
    我负责的: rows.filter(({ task }) => !!me && task.assignee === me),
    已逾期: rows.filter(row => row.overdueDays > 0),
  }
  const shown = groups[scope as keyof typeof groups]
  if (compare) shown.sort((a, b) => compare(a.task.due, b.task.due))
  useEffect(() => {
    if (!focusId) return
    const el = document.getElementById('task-' + focusId)
    if (el) readTask(project.id, focusId)
    el?.querySelector('button')?.focus({ preventScroll: true })
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [focusId, project.id])

  function resetFilters(plan = '') {
    setScope('全部任务')
    search('')
    setStatus('')
    onFilter(plan)
  }

  const empty = !tasks.length || (!planTasks.length && !term && !stage && scope === '全部任务')
  return (
    <section className="project-tasks task-view" aria-label="项目任务">
      <div className="task-overview">
        <span className="task-symbol"><Icon size={24} strokeWidth={1.8} /></span>
        <div>
          <h2 title={planTitle}>{planTitle || '项目任务'}</h2>
          {!!active.length && <div className="task-progress">
            <span className="activity-meter" aria-hidden="true"><i style={{ width: (100 * done / active.length) + '%' }} /></span>
            已完成 {done} / {active.length}
          </div>}
        </div>
        {manage && (plans.length
          ? <button className="project-btn primary" onClick={() => edit({})}><Plus size={16} />新建任务</button>
          : <button className="project-btn" onClick={onPlans}>前往目标计划<ChevronRight size={15} /></button>)}
      </div>
      <ProjectToolbar kind="任务" groups={groups} scope={scope} setScope={setScope} query={query} search={search}>
        {!!plans.length && !singlePlan && <label className="task-picker" data-active={!!selected}>
          <ListFilter size={15} />
          <select aria-label="按目标计划筛选" value={selected} title={planNames.get(selected)}
            onChange={e => onFilter(e.target.value)}>
            <option value="">全部目标计划</option>
            {plans.map(plan => <option key={plan.id} value={plan.id}>{plan.title}</option>)}
          </select>
          <ChevronDown size={14} />
        </label>}
      </ProjectToolbar>
      {offline ? <p role="status">项目刷新失败，请联网后刷新项目。</p>
        : !manage ? <p role="status">{project.phase === 'archived' ? '项目已归档，任务仅供查看。' : '仅项目管理人员可维护任务。'}</p>
        : !plans.length && !!tasks.length && <p role="status">当前展示流程步骤。请先创建目标计划，再添加独立任务。</p>}

      {!empty && <div className="task-grid">
        <table aria-label="任务列表">
          <colgroup>
            <col /><col className="task-owner" /><col className="task-state" />
            <col className="task-rank" /><col className="task-date" /><col className="task-arrow" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">任务名称</th>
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
              {heading}
              <th aria-label="查看" />
            </tr>
          </thead>
          <tbody>
            {shown.map(({ task: t, subtitle, name, overdueDays }) => (
              <tr key={t.id} id={'task-' + t.id} aria-current={focusId === t.id ? 'true' : undefined}
                onClick={() => { readTask(project.id, t.id); edit({ task: t }) }}>
                <th scope="row">
                  <button title={t.title}><span>{unread?.includes(t.id) && <i className="task-unread" title="新任务" />}{t.title}</span></button>
                  {subtitle && <small className="task-subtitle" title={subtitle}>{subtitle}</small>}
                </th>
                <td><Assignee name={name} assigned={!!t.assignee} mine={t.assignee === me} /></td>
                <td><Phase value={t.status} /></td>
                <td className="task-rank">
                  {t.priority ? <span className="task-priority" data-priority={t.priority}>
                    <i aria-hidden="true" />{taskPriority[t.priority]}
                  </span> : '—'}
                </td>
                <td className="task-date">{t.due
                  ? <time dateTime={t.due}>{t.due}
                    {overdueDays > 0 && <small>逾期 {overdueDays} 天</small>}
                  </time>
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
        <strong>{selected ? '此目标计划还没有任务' : '暂无项目任务'}</strong>
        {manage && <p>{!plans.length ? '请先创建目标计划，再为它添加任务。'
          : '新建任务，安排负责人、工期和验收标准。'}</p>}
      </div>}
      {editor && <TaskDialog project={project} task={editor.task} person={person} planId={selected}
        startChat={startChat} onClose={saved => {
          if (saved && !editor.task) resetFilters(selected && saved)
          else if (selected && saved) onFilter(saved)
          edit(undefined)
          onReturn?.()
        }} />}
    </section>
  )
}
