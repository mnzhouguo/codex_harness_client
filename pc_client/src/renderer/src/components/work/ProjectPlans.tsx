import { useWorkPosition, type ViewPosition } from './WorkViewTools'
import { useEffect, useState } from 'react'
import { Columns3, Search, X } from 'lucide-react'
import type { Plan, Project } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { notify } from '../AppDialog'
import { PlanBatch } from './PlanFields'
import { PlanDetails, PlanForm, type PlanEditor, type ShowTasks } from './PlanPanel'
import { PlanToolbar } from './PlanToolbar'
import { PlanViews } from './PlanViews'
import { TaskShortcuts } from './TaskShortcuts'
import { useTaskBatch } from './TaskBatch'
import { dayString, readLayout, taskError } from './taskListModel'
import { useExecutions } from './taskExecution'
import { useScope } from './room'
import { defaultPlanView, groupPlans, planFilters, planGroups, planLayout, planRows, savePlan, stages, type PlanRow, type PlanView } from './planModel'
import './plans.css'

type Props = {
  initialId?:string
  onReturn?:()=>void
  project:Project
  person:(id:string)=>string
  manage:boolean
  onTasks:ShowTasks
  config:boolean
  hideConfig:()=>void
}
type Saved = ViewPosition & {view:PlanView; selected?:string}

function previous(key:string,initialId?:string):Saved {
  const layout = readLayout(key,planLayout,planGroups)
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (!initialId && cached?.view && Array.isArray(cached.view.collapsed))
      return {...cached,view:{...cached.view,...layout}}
  } catch { /* 无缓存时使用默认视图 */ }
  return {view:{...defaultPlanView,...layout},selected:initialId,top:0}
}

export function ProjectPlans(props:Props) {
  const storage = 'plan-view-v1:' + JSON.stringify([useScope(),props.project.id])
  return <Plans key={storage} storage={storage} {...props}/>
}

function Plans({ project,initialId,onReturn,person,manage,onTasks,config,hideConfig,storage }:Props & {storage:string}) {
  const {me,error:offline} = useAppStore(s => s.work)
  const ai = useExecutions()
  const [saved] = useState(() => previous(storage,initialId))
  const [view,setView] = useState(saved.view)
  const [selected,select] = useState(saved.selected)
  const [panel,show] = useState(!!initialId)
  const [editor,edit] = useState<PlanEditor>()
  const [busy,lock] = useState(false)
  const [error,fail] = useState('')
  const [notice,report] = useState('')
  const [today,setDay] = useState(dayString)
  const [moving,move] = useState<Plan>()
  const writable = manage && !offline
  const fallback = !project.plans?.length && !!project.tasks?.length
  const rows = planRows(project,person,writable,today,ai,moving)
  const current = rows.find(r => r.key === selected)
  const { board, group, density, columns, hidden, widths, status, owner, progress } = view
  const term = view.query.trim().toLowerCase()
  const counts = rows.filter(r => {
    if (status && status !== r.plan.stage || owner && owner !== (r.plan.assignee ?? '-')) return false
    if (!fallback && progress && !(progress === '有逾期任务' ? r.overdue : progress === '有待验收任务' ? r.review
      : progress === 'AI 待处理' ? r.attention : progress === 'AI 运行中' ? r.running : progress === r.progress)) return false
    return !term || [r.title,r.owner,r.plan.description,stages[r.plan.stage],...r.tasks.map(t => t.title)]
      .some(s => s?.toLowerCase().includes(term))
  })
  const shown = counts.filter(r => (!view.mine || r.plan.assignee === me) && (!view.late || r.late))
  const groups = groupPlans(shown,view,today)
  const visible = groups.flatMap(g => view.collapsed.includes(g.key) ? [] : g.items)
  const batch = useTaskBatch(visible,busy)
  const {scroll,reset} = useWorkPosition(onReturn ? undefined : storage,saved,view,selected,panel,!!rows.length)
  useEffect(() => {
    const timer = setInterval(() => setDay(dayString()),60000)
    return () => clearInterval(timer)
  },[])
  useEffect(() => {
    if (config) { show(false); edit(undefined) }
  },[config])
  useEffect(() => {
    try { localStorage.setItem(storage,JSON.stringify({board,group,density,columns,hidden,widths})) }
    catch { /* 仅保留当前视图 */ }
  },[storage,board,group,density,columns,hidden,widths])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => report(''),3500)
    return () => clearTimeout(timer)
  },[notice])
  function change(patch:Partial<PlanView>) {
    if (patch.widths && Object.keys(patch).length === 1) {
      setView(old => ({...old,...patch}))
      return
    }
    batch.clear()
    setView(old => ({...old,collapsed:[],...patch}))
    if (!patch.collapsed) reset()
  }
  function close() {
    show(false)
    edit(undefined)
    onReturn?.()
  }
  function open(r:PlanRow) {
    if (fallback) return onTasks('',r.key)
    hideConfig()
    edit(undefined)
    select(r.key)
    show(true)
  }
  function startEdit(r:PlanRow) {
    if (!r.editable || busy) return
    batch.clear()
    open(r)
    edit({plan:r.plan,stage:r.plan.stage})
  }
  function create(quick = false,stage:Plan['stage'] = 'todo') {
    if (busy || !writable) return
    batch.clear()
    hideConfig()
    show(false)
    edit({stage,quick})
  }
  async function run(action:()=>Promise<void>) {
    if (busy) return
    fail('')
    report('')
    lock(true)
    try { await action() }
    catch (err) { fail(taskError(err)) }
    finally { lock(false) }
  }
  function update(r:PlanRow, fields:Partial<Plan>) {
    if (!r.editable || busy || editor) return
    void run(async () => {
      if (fields.stage) move({...r.plan,stage:fields.stage})
      try { await savePlan(project,fields,r.plan) }
      catch (err) {
        if (!fields.stage) throw err
        notify(taskError(err),'目标计划状态更新失败')
      } finally { move(undefined) }
    })
  }
  const tools = {project,person,busy:busy || !!editor,update}
  const form = editor && <PlanForm editor={editor} project={project} person={person}
    onClose={() => editor.plan ? edit(undefined) : close()}
    saved={(id,repeat) => {
      if (!editor.plan) change(planFilters)
      select(id)
      if (!repeat) close()
      report(editor.plan ? '目标计划已更新' : '目标计划已创建')
    }}/>
  const warning = offline ? '项目刷新失败，当前显示的可能是旧数据。请刷新项目后再操作。'
    : project.phase === 'archived' ? '项目已归档，目标计划仅供查看。'
    : fallback ? '暂无独立目标计划，以下为任务进度。' : ''
  return <section className="tasks-surface plan-view" aria-label="目标计划管理" aria-busy={busy}>
    <div className="tasks-list">
      <PlanToolbar view={view} rows={rows} counts={counts} me={me} change={change}
        create={writable ? create : undefined} busy={busy} fallback={fallback}/>
      {editor?.quick && form}
      {!editor && <PlanBatch batch={batch} tools={tools} run={run} report={report}/>}
      {moving && <span className="sr-only" role="status">正在更新「{moving.title}」</span>}
      {warning && <p className="tasks-notice" role="status">{warning}</p>}
      {error && <div className="tasks-notice" role="alert">{error}<button aria-label="关闭提示" onClick={() => fail('')}><X size={14}/></button></div>}
      <div className="tasks-scroll" data-density={density} ref={scroll}>
        {shown.length || (!rows.length && board) ?
          <PlanViews tools={tools} groups={groups} batch={batch} view={view} change={change}
            onTasks={onTasks} selected={selected} open={open} create={writable && !fallback ? stage => create(false,stage) : undefined}
            moving={moving} fallback={fallback}/> :
          <div className="project-empty">
            <span>{rows.length ? <Search size={24}/> : <Columns3 size={24}/>}</span>
            <strong>{rows.length ? '没有符合条件的' + (fallback ? '任务' : '目标计划') : '暂无目标计划'}</strong>
            {!!rows.length && <button className="project-btn" onClick={() => change(planFilters)}>清除筛选</button>}
          </div>}
      </div>
      <footer className="tasks-foot">
        <span>显示 {shown.length} 项</span>
        <TaskShortcuts kind="目标计划" scroll={scroll} visible={visible} selected={selected} panel={panel}
          batch={batch} open={open} select={select} edit={startEdit} disabled={tools.busy}
          create={writable ? () => create() : undefined} quick={writable ? () => create(true) : undefined}
          switchView={() => change({board:!board})}/>
        {notice && <span role="status">{notice}</span>}
        {!!rows.length && <div className="tasks-progress">{fallback ? '任务' : '计划'}已完成 {rows.filter(r => r.plan.stage === 'done').length} / {rows.length}</div>}
      </footer>
    </div>
    {editor ? !editor.quick && form : panel && current && <PlanDetails key={current.key} row={current}
      tools={tools} visible={visible} open={open} close={close} edit={() => startEdit(current)} onTasks={onTasks} ai={ai}/>}
  </section>
}
