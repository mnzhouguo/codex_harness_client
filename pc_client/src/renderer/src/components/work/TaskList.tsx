import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ListChecks, RefreshCw, Search, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { canManageProject, type Project, type Task } from '@shared/models/project'
import { openNewConversation, useAppStore } from '../../stores/app_store'
import { readTask } from './ProjectAlert'
import { useScope } from './room'
import { confirmCancel } from './TaskFields'
import { TaskDetails, TaskPanel } from './TaskPanel'
import { TaskEditor } from './TaskEditor'
import { TaskBatch, useTaskBatch } from './TaskBatch'
import { TaskQuickCreate } from './TaskQuickCreate'
import { TaskViews } from './TaskViews'
import { TaskShortcuts } from './TaskShortcuts'
import { TaskToolbar } from './TaskToolbar'
import { dayString, groupsFor, initialView, inRange, matches, planKey, readLayout, resetFilters, saveTask, taskError, taskKey, taskRows, type TaskRow, type View } from './taskListModel'
import './task-list.css'
import './task-views.css'

type Props = {
  project?: Project
  focusId?: string | null
  planId?: string
  onReturn?: () => void
  onPlans?: () => void
  config?: boolean
  hideConfig?: () => void
}

type Saved = { view: View; top: number; selected?: string }
function previous(key: string, { project, focusId, planId }: Props): Saved {
  let saved: Saved = { view: initialView, top: 0 }
  try {
    const cached = sessionStorage.getItem(key)
    const state = cached && JSON.parse(cached)
    if (state?.view?.filters && Array.isArray(state.view.collapsed)) saved = state
  } catch { /* 存储不可用时使用默认视图 */ }
  const layout = readLayout(key)
  saved.view = { ...initialView, ...saved.view, ...layout }
  if (project && (planId !== undefined || focusId)) {
    const filters = planId ? { plan: planKey(project, planId) } : {}
    return { view: { ...initialView, ...layout, range: 'all', filters }, top: 0,
      selected: focusId ? taskKey(project.id, focusId) : undefined }
  }
  return saved
}

export function TaskList(props: Props) {
  const scope = useScope()
  const storage = 'task-view-v1:' + JSON.stringify([scope, props.project?.id ?? null])
  return <List key={storage + (props.focusId ?? '')} {...props} storage={storage}/>
}

function List(props: Props & { storage: string }) {
  const { project, storage, focusId, onPlans, onReturn, config, hideConfig } = props
  const work = useAppStore(s => s.work)
  const navigate = useNavigate()
  const [saved] = useState(() => previous(storage, props))
  const [view, setView] = useState(saved.view)
  const [selected, select] = useState(saved.selected)
  const [panel, show] = useState(!!onReturn && !!focusId)
  const [editor, edit] = useState<{ projectId: string; task?: Task }>()
  const [busy, saving] = useState(false)
  const [error, fail] = useState('')
  const [quick, showQuick] = useState(false)
  const [notice, report] = useState('')
  const [loading, load] = useState(!project)
  const [today, setDay] = useState(dayString)
  const scroll = useRef<HTMLDivElement>(null)
  const offset = useRef(saved.top)
  const personal = !project
  const manage = project && canManageProject(project, work.me) && !work.error
  const { rows, person } = taskRows(work, today, project)
  const current = rows.find(r => r.key === selected)
  const formProject = editor && work.projects?.find(p => p.id === editor.projectId)
  const plan = project?.plans?.find(p => planKey(project, p.id) === view.filters.plan)
  const hidePlan = !!project && (!!plan || (project.plans?.length === 1 && rows.every(r => r.task.plan === project.plans![0].id)))
  const progress = rows.filter(r => (!plan || r.task.plan === plan.id) && r.task.status !== 'cancelled')
  const done = progress.filter(r => r.task.status === 'done').length
  const counts = rows.filter(r => matches(r, view))
  const shown = counts.filter(r => inRange(r, view.range, personal) && (!view.mine || r.task.assignee === work.me) && (!view.late || r.late))
  const groups = groupsFor(shown, view, personal)
  const visible = groups.flatMap(({key, items}) => view.collapsed.includes(key) ? [] : items)
  const batch = useTaskBatch(visible,busy)
  const { board, group, density, columns, hidden, widths } = view
  useEffect(() => {
    try { localStorage.setItem(storage, JSON.stringify({ board, group, density, columns, hidden, widths })) }
    catch { /* 本地存储不可用时仅保留当前视图 */ }
  }, [storage, board, group, density, columns, hidden, widths])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => report(''), 3500)
    return () => clearTimeout(timer)
  }, [notice])

  function change(patch: Partial<View>) {
    if (patch.widths && Object.keys(patch).length === 1) {
      setView(old => ({...old,...patch}))
      return
    }
    batch.clear()
    setView(old => ({ ...old, collapsed: [], ...patch }))
    if (!patch.collapsed && scroll.current) {
      offset.current = 0
      scroll.current.scrollTop = 0
    }
  }
  function clear() {
    change(resetFilters(view,'all'))
  }
  function close() {
    show(false)
    edit(undefined)
    onReturn?.()
  }
  function open(row: TaskRow) {
    edit(undefined)
    hideConfig?.()
    select(row.key)
    readTask(row.project.id, row.task.id)
    show(true)
  }
  function create() {
    if (!project || !manage || busy) return
    hideConfig?.()
    batch.clear()
    showQuick(false)
    edit({projectId: project.id})
    show(true)
  }
  async function refresh() {
    load(true)
    fail('')
    try {
      await window.api.workList()
    } catch (e) {
      fail(taskError(e))
    } finally { load(false) }
  }
  useEffect(() => {
    if (personal) void refresh()
    const timer = setInterval(() => setDay(dayString()), 60000)
    return () => clearInterval(timer)
  }, [personal])
  useEffect(() => {
    if (config) { show(false); edit(undefined) }
  }, [config])
  useLayoutEffect(() => {
    if (scroll.current && rows.length) scroll.current.scrollTop = offset.current
  }, [!!rows.length])
  useLayoutEffect(() => () => {
    try { sessionStorage.setItem(storage, JSON.stringify({ view, selected, top: offset.current })) } catch { /* 仅当前页面有效 */ }
  }, [storage, view, selected])
  useLayoutEffect(() => {
    if (panel && selected) scroll.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' })
  }, [panel, selected])
  const located = useRef('')
  useEffect(() => {
    if (!current || !focusId || focusId !== current.task.id || located.current) return
    const title = scroll.current?.querySelector<HTMLButtonElement>('[aria-current] .task-name')
    if (!title) return
    located.current = current.key
    readTask(current.project.id, focusId)
    title.focus({preventScroll:true})
    title.scrollIntoView?.({ block: 'nearest' })
  }, [current, focusId])

  async function run(action: () => Promise<unknown>) {
    if (busy) return
    report('')
    saving(true)
    fail('')
    try { await action() }
    catch (e) { fail(taskError(e)) }
    finally { saving(false) }
  }
  function chat(row: TaskRow) {
    if (row.chat) void run(async () => {
      await openNewConversation(row.project.id, row.task.id)
      readTask(row.project.id, row.task.id)
      navigate('/')
    })
  }
  function update(row: TaskRow, patch: Partial<Task>) {
    if (row.editable) void run(async () => {
      if (patch.status === 'cancelled' && !await confirmCancel()) return
      await saveTask(row.project, { ...row.task, ...patch })
      if (patch.status && !inRange({ ...row, task:{...row.task,...patch} },view.range,personal))
        report('状态已更新，任务已移出当前范围')
    })
  }
  const tools = { today, person, busy, update }
  const noPlan = !!project && !project.plans?.length
  const empty = !rows.length || (!!plan && !rows.some(r => r.task.plan === plan.id))
  const createAction = manage && !noPlan ? create : undefined
  const form = editor && formProject
  const destinations = (project ? [project] : work.projects ?? []).filter(p =>
    !work.error && canManageProject(p, work.me) && p.plans?.length && (project || p.members?.includes(work.me!)))
  const quickAction = destinations.length && !quick && !form ? () => {
    batch.clear()
    hideConfig?.()
    show(false)
    showQuick(true)
  } : undefined
  function startEdit(row: TaskRow) {
    batch.clear()
    open(row)
    edit({projectId:row.project.id, task:row.task})
  }
  function created(p: Project, id: string, planId: string, repeat: boolean) {
    const next = resetFilters(view,'open')
    if (plan) next.filters.plan = planKey(p,planId)
    change(next)
    select(taskKey(p.id,id))
    showQuick(repeat)
    report('任务已创建')
  }
  return <section className="tasks-surface" aria-label={personal ? '个人任务' : '项目任务'}>
    <div className="tasks-list">
      {personal && <header className="tasks-head">
        <h1>我的任务</h1>
        <button className="project-btn" aria-label="刷新任务" onClick={refresh} disabled={loading}>
          <RefreshCw size={14}/>{loading ? '刷新中' : '刷新'}</button>
      </header>}
      <TaskToolbar project={project} rows={rows} counts={counts} view={view} change={change}
        me={work.me} create={empty ? undefined : createAction} quick={quickAction} disabled={busy}/>
      {quick && <TaskQuickCreate projects={destinations} personal={personal} person={person}
        defaults={{plan:plan?.id, assignee:view.mine ? work.me : view.filters.assignee,
          due:view.filters.due === '今天' ? today : null,
          priority:view.filters.priority?.split(',')[0] as Task['priority']}}
        onCreated={created} onClose={() => showQuick(false)}/>}
      {!quick && !form && <TaskBatch batch={batch} busy={busy} run={run} report={report} person={person}/>}
      {(error || work.error || project?.phase === 'archived' || (manage && noPlan && !empty)) &&
        <div className="tasks-notice" role={error ? 'alert' : 'status'}>
          {error || (work.error ? '暂时无法获取最新任务，请联网后刷新。' :
            project?.phase === 'archived' ? '项目已归档，任务仅供查看。' : '当前仅展示流程步骤，请先创建目标计划。')}
          {error ? <button aria-label="关闭提示" onClick={() => fail('')}><X size={14}/></button> :
            manage && noPlan && <button onClick={onPlans}>前往目标计划</button>}
        </div>}
      <div className="tasks-scroll" ref={scroll} onScroll={e => {offset.current = e.currentTarget.scrollTop}}
        aria-busy={loading} data-density={view.density}>
        {!!shown.length ? <TaskViews {...tools} busy={busy || !!form || quick} view={view} change={change} groups={groups}
          personal={personal} hidePlan={hidePlan} selected={selected} open={open} chat={chat} batch={batch}/> : loading ? <div className="tasks-loading" role="status">正在加载任务…</div>
          : <div className="project-empty">
            <span>{empty ? <ListChecks size={24}/> : <Search size={22}/>}</span>
            <strong>{work.error && !rows.length ? '无法加载任务' : !empty ? '没有符合条件的任务' :
              plan ? '此目标计划还没有任务' : personal ? '暂无分配给你的任务' : '暂无项目任务'}</strong>
            {!empty ? <button className="project-btn" onClick={clear}>清除筛选</button>
              : manage && noPlan ? <button className="project-btn" onClick={onPlans}>前往目标计划</button>
              : createAction ? <button className="project-btn primary" onClick={create}>新建任务</button>
              : personal && <Link to="/projects">前往项目</Link>}
          </div>}
      </div>
      <footer className="tasks-foot">
        <span>显示 {shown.length} 项</span>
        <TaskShortcuts scroll={scroll} visible={visible} selected={selected} panel={panel} batch={batch}
          disabled={!!form || quick || busy} open={open} select={select} edit={startEdit} quick={quickAction}
          create={createAction} switchView={() => change({board:!board})}/>
        {busy ? <span role="status">处理中…</span> : notice && <span role="status">{notice}</span>}
        {project && !!progress.length && <span className="tasks-progress">
          {plan ? '计划进度' : '项目进度'}
          <span className="activity-meter" aria-hidden="true"><i style={{width: 100 * done / progress.length + '%'}}/></span>
          <span>已完成 {done} / {progress.length}</span>
        </span>}
      </footer>
    </div>
    {panel && (form || current) && <TaskPanel editing={!!form} onClose={close}>
      {editor && formProject ? <TaskEditor project={formProject} task={editor.task} person={person}
        planId={plan?.id} onClose={() => editor.task ? edit(undefined) : close()}
        onSaved={(id, taskId) => {
          if (!editor.task) change({ ...resetFilters(view, 'open'), filters: plan ? {plan: planKey(formProject, id)} : {} })
          else if (plan && id !== plan.id) change({ filters: { ...view.filters, plan: planKey(formProject, id) } })
          if (taskId) select(taskKey(formProject.id, taskId))
          close()
        }}/> : current && <TaskDetails key={current.key} row={current} {...tools} personal={personal} rows={rows} visible={visible}
          onClose={close} select={open} chat={() => chat(current)}
          edit={() => startEdit(current)}/>}
    </TaskPanel>}
  </section>
}
