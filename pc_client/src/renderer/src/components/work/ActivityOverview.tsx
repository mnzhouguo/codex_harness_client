import { useLayoutEffect, useRef } from 'react'
import { ChevronDown, ChevronRight, ListChecks, Target } from 'lucide-react'
import type { Project } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { ExecutionLink } from './TaskSignals'
import { TaskState } from './TaskFields'
import { useExecutions } from './taskExecution'
import { dateLabel, taskRows, unfinished } from './taskListModel'
import { phaseName } from './Phase'
import { stages } from './planModel'
import type { ActivityView } from './activityFeed'

type Props = {
  project: Project
  storage: string
  today: string
  view: ActivityView
  change: (patch:Partial<ActivityView>) => void
  onPlans: (id?:string) => void
  onTasks: (id?:string) => void
}

function Progress({title,items,onOpen}: {title:string; items:string[]; onOpen:()=>void}) {
  const counts = new Map<string,number>()
  for (const status of items) counts.set(status,(counts.get(status) ?? 0) + 1)
  const order = ['todo','doing','running','review','paused','done']
  const states = [...counts].sort(([a],[b]) => order.indexOf(a) - order.indexOf(b))
  const done = counts.get('done') ?? 0
  const percent = items.length ? Math.round(100 * done / items.length) : 0
  const plan = title === '目标计划'
  const Icon = plan ? Target : ListChecks
  return <button className="activity-progress" onClick={onOpen} aria-label={'查看' + title}>
    <span className="activity-progress-title">
      <Icon size={15}/><strong>{title}</strong>
      <span>{items.length ? '已完成 ' + done + ' / ' + items.length : '暂无' + title}</span>
      <ChevronRight size={14}/>
    </span>
    {!!items.length && <>
      <span className="activity-ratio">
        <span className="activity-meter"><i style={{width:percent+'%'}}/></span>
        <b>{percent}%</b>
      </span>
      <span className="activity-breakdown">
        {states.map(([key,count]) => <span key={key} data-stage={key}>
          {plan ? stages[key as keyof typeof stages] : phaseName(key)} {count}
        </span>)}
      </span>
    </>}
  </button>
}

export function ActivityOverview({project,today,view,storage,change,onPlans,onTasks}:Props) {
  const work = useAppStore(s => s.work)
  const ai = useExecutions()
  const {mine,pending,summaryOpen} = view
  const pendingList = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = pendingList.current
    if (!el) return
    const key = storage + ':pending:' + pending + String(mine)
    try { el.scrollTop = Number(sessionStorage.getItem(key)) || 0 } catch { /* 窗口存储不可用 */ }
    return () => {
      try { sessionStorage.setItem(key,String(el.scrollTop)) } catch { /* 存储已满 */ }
    }
  },[storage,mine,pending])
  const {rows} = taskRows(work,today,project,ai)
  const tasks = rows.filter(r => r.task.status !== 'cancelled')
  const todo = tasks.filter(r => unfinished(r.task) && (!mine || r.task.assignee === work.me))
    .sort((a,b) => (a.remaining ?? Infinity) - (b.remaining ?? Infinity))
  const ranges = [
    {name:'全部',rows:todo},
    {name:'已逾期',rows:todo.filter(r => r.late)},
    {name:'待验收',rows:todo.filter(r => r.task.status === 'review')},
  ]
  const shown = ranges.find(r => r.name === pending)?.rows ?? todo
  const archived = project.phase === 'archived'
  return <section className="activity-overview" aria-label="进度与待办" data-expanded={summaryOpen}>
    <button className="activity-summary-toggle" aria-expanded={summaryOpen} onClick={() => change({summaryOpen:!summaryOpen})}>
      <strong>进度概览</strong>{!archived && <span>待办任务 {todo.length}</span>}<ChevronDown size={15}/>
    </button>
    <div className="activity-overview-content">
      <section className="activity-stats" aria-label="进度概览">
        <h2>进度概览</h2>
        <Progress title="目标计划" items={(project.plans ?? []).map(p => p.stage)} onOpen={() => onPlans()}/>
        <Progress title="任务" items={tasks.map(r => r.task.status)} onOpen={() => onTasks()}/>
      </section>
      {!archived && <section className="activity-upcoming" aria-label="待办任务">
        <header><h2>待办任务</h2>
          <label><input type="checkbox" checked={mine} onChange={e => change({mine:e.target.checked})}/>我负责的</label>
        </header>
        <div className="tasks-scopes" role="group" aria-label="待办范围">
          {ranges.map(({name,rows}) => <button key={name} aria-pressed={name === pending} onClick={() => change({pending:name})}>
            {name} <small data-late={name === '已逾期' && !!rows.length}>{rows.length}</small>
          </button>)}
        </div>
        <div className="activity-pending" ref={pendingList} key={pending+String(mine)}>
          {!shown.length && <p>{pending === '全部' && !mine ? '暂无待办任务' : '没有符合条件的待办任务'}</p>}
          {shown.map(row => <div key={row.key}>
            <button className="activity-task" title={row.title} onClick={() => onTasks(row.task.id)}>
              <strong>{row.title}</strong>
              <span><TaskState value={row.task.status}/><span>{row.person}</span>
                <time data-late={row.late} data-today={row.remaining === 0} dateTime={row.task.due || undefined}
                  title={row.task.due || '未设置截止日期'}>
                  {row.task.due ? dateLabel(row,today) + (row.remaining === 0 ? '截止' : '') : '未排期'}
                </time>
              </span>
            </button>
            {row.execution?.live && <ExecutionLink value={row.execution}/>}
          </div>)}
        </div>
      </section>}
    </div>
  </section>
}
