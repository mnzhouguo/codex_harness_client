import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, History, Search } from 'lucide-react'
import type { Project } from '@shared/models/project'
import { useScope } from './room'
import { dayString } from './taskListModel'
import { TaskShortcuts } from './TaskShortcuts'
import { useWorkPosition, type ViewPosition } from './WorkViewTools'
import { ActivityToolbar } from './ActivityToolbar'
import { ActivityOverview } from './ActivityOverview'
import { ActivityDetails, ActivityRecords } from './ActivityRecords'
import {
  activityRows, filterActivity, filters, groupActivity, grouping, initialActivity, inScope, pageSize,
  type Activity, type ActivityView, type Person,
} from './activityFeed'
import './project-activity.css'

type Props = {
  project: Project
  person: Person
  offline: boolean
  config: boolean
  hideConfig: () => void
  onPlans: (id?:string) => void
  onTasks: (id?:string) => void
}

type Saved = ViewPosition & {view:ActivityView; selected?:string}
function previous(key:string):Saved {
  const saved:Saved = {view:initialActivity,top:0}
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (cached?.view && Array.isArray(cached.view.collapsed)) Object.assign(saved,cached)
    const prefs = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (prefs && typeof prefs.list === 'boolean' && typeof prefs.overview === 'boolean' &&
        Object.hasOwn(grouping,prefs.group) && ['标准','紧凑','摘要'].includes(prefs.density)) {
      const {list,group,density,overview} = prefs
      saved.view = {...saved.view,list,group,density,overview}
    }
  } catch { /* 存储不可用时使用默认视图 */ }
  return saved
}

export function ProjectActivity(props:Props) {
  const storage = 'activity-view-v1:' + JSON.stringify([useScope(),props.project.id])
  return <Feed key={storage} storage={storage} {...props}/>
}

function Feed({project,person,offline,config,hideConfig,onPlans,onTasks,storage}:Props & {storage:string}) {
  const [saved] = useState(() => previous(storage))
  const [view,setView] = useState(saved.view)
  const [selected,select] = useState(saved.selected)
  const [panel,show] = useState(false)
  const [today,setDay] = useState(dayString)
  const {list,group,overview,density,oldest,collapsed,limit} = view
  const rows = useMemo(() => activityRows(project,person),[project,person])
  const filtered = filterActivity(rows,view,today)
  const shown = filtered.filter(item => inScope(item,view.scope))
  if (oldest) shown.reverse()
  const groups = groupActivity(shown,group,today,limit)
  const visible = groups.flatMap(g => collapsed.includes(g.key) ? [] : g.items)
  const current = panel && visible.find(r => r.key === selected)
  const {scroll,reset} = useWorkPosition(storage,saved,view,selected,!!current,!!rows.length)

  useEffect(() => {
    if (config) show(false)
  },[config])
  useEffect(() => {
    const timer = setInterval(() => setDay(dayString()),60000)
    return () => clearInterval(timer)
  },[])
  useEffect(() => {
    try { localStorage.setItem(storage,JSON.stringify({list,group,overview,density})) }
    catch { /* 仅保留当前视图 */ }
  },[storage,list,group,overview,density])

  function change(patch:Partial<ActivityView>) {
    const refilter = Object.keys(patch).some(k => k in filters || k === 'oldest')
    if (refilter || patch.group) {
      reset()
      show(false)
      select(undefined)
    }
    setView(old => ({
      ...old,
      ...(refilter && {limit:pageSize}),
      ...((refilter || patch.group) && {collapsed:[],summaryOpen:false}),
      ...patch,
    }))
  }
  function toggle(key:string) {
    if (groups.find(g => g.key === key)?.items.some(i => i.key === selected)) show(false)
    change({collapsed:collapsed.includes(key) ? collapsed.filter(k => k !== key) : [...collapsed,key]})
  }
  function open(row:Activity) {
    hideConfig()
    select(row.key)
    show(true)
  }
  function close() {
    show(false)
    requestAnimationFrame(() => scroll.current?.querySelector<HTMLButtonElement>('[aria-current] .task-name')?.focus({preventScroll:true}))
  }
  return <section className="project-activity tasks-surface" aria-label="项目动态">
    <div className="tasks-list">
      <ActivityToolbar rows={rows} filtered={filtered} view={view} change={change}/>
      {offline && <p role="status" className="tasks-notice">暂时无法获取最新动态，当前显示上次同步的内容。请联网后刷新项目。</p>}
      <div className="activity-body">
        <div className="tasks-scroll activity-feed" ref={scroll} data-density={density}>
          {shown.length ? <>
            <ActivityRecords groups={groups} selected={selected} view={view} open={open} toggle={toggle} onPlans={onPlans}/>
            {shown.length > limit && <button className="project-btn activity-more" onClick={() => change({limit:limit+pageSize})}>
              {oldest ? '查看更多动态' : '查看更早动态'}<ChevronDown size={14}/>
            </button>}
          </> : <div className="project-empty">
            <span>{rows.length ? <Search size={24}/> : <History size={24}/>}</span>
            {rows.length ? <>
              <strong>没有符合条件的动态</strong>
              <button className="project-btn" onClick={() => change(filters)}>清除筛选</button>
            </> : <>
              <strong>{offline ? '暂时无法加载动态' : '还没有项目动态'}</strong>
              {!offline && <p>目标计划更新、成员变更和交付记录会显示在这里。</p>}
            </>}
          </div>}
        </div>
        {overview && !current && <ActivityOverview project={project} today={today} view={view}
          storage={storage} change={change} onPlans={onPlans} onTasks={onTasks}/>}
      </div>
      <footer className="tasks-foot">
        <span role="status">已加载 {Math.min(limit,shown.length)} / {shown.length} 条动态</span>
        <TaskShortcuts kind="动态" scroll={scroll} visible={visible} selected={selected} panel={!!current} open={open}
          select={select} switchView={() => change({list:!list})}/>
        <span className="tasks-progress">{oldest ? '最早在前' : '最新在前'}</span>
      </footer>
    </div>
    {current && <ActivityDetails item={current} project={project} person={person} visible={visible}
      open={open} close={close} onPlans={onPlans}/>}
  </section>
}
