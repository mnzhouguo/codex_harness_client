import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUpRight, CalendarDays, CheckCheck, ChevronDown, ChevronRight, ChevronUp,
  CircleAlert, FileUp, FolderOpen, Users, X,
} from 'lucide-react'
import type { Project } from '@shared/models/project'
import { TaskPanel } from './TaskPanel'
import { PlanStage } from './PlanFields'
import { categories, type Activity, type ActivityView, type Person, type ActivityGroup } from './activityFeed'

const icons = {team:Users,plan:CalendarDays,delivery:CheckCheck,project:FolderOpen,attention:CircleAlert,file:FileUp}
const clock = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
const stamp = (time:number) => new Date(time).toLocaleString('zh-CN',{hour12:false})
type Actions = {open:(row:Activity)=>void; onPlans:(id:string)=>void}
type Props = Actions & {
  groups:ActivityGroup[]
  view:ActivityView
  selected?:string
  toggle:(key:string)=>void
}

function EventTime({item,full}:{item:Activity;full:boolean}) {
  return <time dateTime={new Date(item.time).toISOString()} title={stamp(item.time)}>
    {full && <span>{item.day}</span>}{clock.format(item.time)}
  </time>
}

function Amount({item}:{item:Activity}) {
  if (item.members && item.members.length > 1) return <small>{item.members.length} 人</small>
  if (item.count) return <small>{item.count} 次</small>
  return null
}

function Note({item,onPlans,list}:{item:Activity;onPlans:Actions['onPlans'];list:boolean}) {
  const [expanded,expand] = useState(false)
  const {note,plan} = item
  const text = useRef<HTMLParagraphElement>(null)
  const [clipped,setClipped] = useState(false)
  useLayoutEffect(() => {
    const el = text.current
    if (!el || list || expanded) return
    const measure = () => setClipped(el.clientHeight
      ? el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1
      : note.length > 80 || note.split('\n').length > 2)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  },[list,expanded,note])
  if (plan) return <button className="activity-plan" title={plan.title} aria-label={'查看目标计划 · '+plan.title}
    onClick={e => {e.stopPropagation();onPlans(plan.id)}}>
    <span>{plan.title}</span><ArrowUpRight size={13}/>
  </button>
  if (!note) return list ? <span className="activity-blank">—</span> : null
  return <>
    <p ref={text} className="activity-note" data-expanded={expanded && !list}>{note}</p>
    {!list && (clipped || expanded) && <button className="activity-expand" aria-expanded={expanded} onClick={e => {
      e.stopPropagation()
      expand(!expanded)
    }}>{expanded ? '收起' : '展开全文'}<ChevronDown size={13}/></button>}
  </>
}

export function ActivityRecords({groups,view,selected,toggle,open,onPlans}:Props) {
  const {list,group,collapsed} = view
  const full = group !== 'day'
  return <div className="activity-records" data-list={list} data-full-date={full}>
    {list && <div className="activity-columns" aria-hidden="true">
      <span>时间</span><span>操作</span><span>操作人</span><span>内容</span>
    </div>}
    {groups.map(({key,title,subtitle,total,items}) => {
      const folded = collapsed.includes(key)
      return <section key={key} className="activity-group">
        <h3><button aria-expanded={!folded} onClick={() => toggle(key)}>
          {folded ? <ChevronRight size={14}/> : <ChevronDown size={14}/>}
          {title}{subtitle && <span>{subtitle}</span>}<small>{items.length < total && items.length + ' / '}{total} 条</small>
        </button></h3>
        {!folded && <ol>{items.map(item => {
          const Icon = icons[item.kind]
          const actor = <span className="activity-actor" title={item.by}>{item.by || '—'}</span>
          const name = <button className="task-name" aria-label={'查看动态 · ' + item.action + ' · ' + stamp(item.time)}>
            {item.action}
          </button>
          const symbol = <span className="activity-symbol" title={categories[item.kind]}><Icon size={15}/></span>
          const note = <Note item={item} onPlans={onPlans} list={list}/>
          return <li key={item.key} className="activity-row" data-kind={item.kind}
            aria-current={selected === item.key || undefined} onClick={() => {
              if (!window.getSelection()?.toString()) open(item)
            }}>
            <EventTime item={item} full={full}/>
            {list ? <>
              <div className="activity-event">{symbol}{name}<Amount item={item}/></div>
              {actor}<div className="activity-content">{note}</div>
            </> : <>
              {symbol}
              <div className="activity-content">
                <div className="activity-event">{item.by && actor}{name}<Amount item={item}/></div>
                {note}
              </div>
            </>}
            <ChevronRight size={14} className="activity-arrow"/>
          </li>
        })}</ol>}
      </section>
    })}
  </div>
}

export function ActivityDetails({item,visible,open,close,onPlans,person,project}:Actions & {
  item:Activity; visible:Activity[]; close:()=>void; person:Person; project:Project
}) {
  const index = visible.indexOf(item)
  const {plan,events = []} = item
  const Icon = icons[item.kind]
  const linked = plan && project.tasks?.filter(t => t.plan === plan.id && t.status !== 'cancelled')
  return <TaskPanel kind="动态" editing={false} onClose={close}>
    <header className="task-panel-head">
      <strong>动态详情</strong>
      <button title="上一条" disabled={index <= 0} onClick={() => open(visible[index-1])}><ChevronUp size={16}/></button>
      <button title="下一条" disabled={index < 0 || index === visible.length-1} onClick={() => open(visible[index+1])}><ChevronDown size={16}/></button>
      <button aria-label="关闭" onClick={close}><X size={17}/></button>
    </header>
    <div key={item.key} className="task-panel-content activity-detail" data-kind={item.kind}>
      <div><span className="activity-symbol"><Icon size={16}/></span>{categories[item.kind]}</div>
      <h2>{item.action}</h2>
      <dl>
        <dt>{events.length > 1 ? '最近操作' : '记录时间'}</dt><dd>{stamp(item.time)}</dd>
        {!plan && <><dt>操作人</dt><dd>{item.by || '未记录'}</dd></>}
        {plan && <>
          <dt>目标计划</dt><dd><Note item={item} list={false} onPlans={onPlans}/></dd>
          <dt>当前状态</dt><dd><PlanStage stage={plan.stage}/></dd>
          <dt>负责人</dt><dd>{plan.assignee ? person(plan.assignee) : '未指派'}</dd>
          <dt>截止日期</dt><dd>{plan.due || '未排期'}</dd>
          {!!linked?.length && <><dt>关联任务</dt><dd>已完成 {linked.filter(t => t.status === 'done').length} / {linked.length}</dd></>}
        </>}
      </dl>
      {plan ? <>
        {plan.description && <><h3>计划说明</h3><p>{plan.description}</p></>}
        <small>计划动态仅保留最近一次更新。负责人和进度取自当前计划。</small>
      </> : item.checks?.length ? <>
        <h3>验证结果</h3>
        <div className="activity-checks">
          {item.checks.map(({key,label}) => <span key={key} data-result={key}>{label}</span>)}
        </div>
        {events[0]?.detail?.report && <><h3>验证报告</h3><p>{events[0].detail.report}</p></>}
      </> : events.length > 1 ? <>
        <h3>合并记录 · {events.length} 次</h3>
        {events.map(event => <div className="activity-change" key={event.rev}>
          <time>{stamp(event.created).split(' ').at(-1)}</time>
          <span>{event.detail?.member ? person(event.detail.member) :
            event.detail?.members?.map(id => person(id)).join('、') || item.action}</span>
        </div>)}
      </> : item.note && <>
        <h3>{item.members ? '涉及成员' : item.kind === 'file' ? '文件名称' : events[0]?.op === 'return' ? '退回原因' : '记录内容'}</h3>
        <p>{item.note}</p>
      </>}
      {!plan && !item.note && events.length === 1 && <>
        <h3>所属项目</h3><p>{project.title}</p>
        {project.goal && <><h3>当前项目目标</h3><p>{project.goal}</p></>}
      </>}
    </div>
    {plan && <footer className="task-panel-foot">
      <button className="project-btn primary task-start" onClick={() => onPlans(plan.id)}>打开目标计划</button>
    </footer>}
  </TaskPanel>
}
