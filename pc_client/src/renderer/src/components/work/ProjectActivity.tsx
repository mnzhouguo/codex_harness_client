import { useState } from 'react'
import { CalendarDays, CheckCheck, ChevronDown, ChevronRight, CircleAlert, FileUp, FolderOpen, History, ListChecks, Users } from 'lucide-react'
import { planStages, type Project } from '@shared/models/project'
import { phaseName } from './Phase'
import { projectActivity } from './activityFeed'
import './project-activity.css'

type Props = {
  project: Project
  person: (id: string, fallback?: string) => string
  offline: boolean
  onPlans: () => void
  onTasks: (id?: string) => void
}
type Entry = ReturnType<typeof projectActivity>[number]
const icons = { team: Users, plan: CalendarDays, delivery: CheckCheck, project: FolderOpen, attention: CircleAlert, file: FileUp }
const scopes = ['全部', '项目进展', '团队变更']
const batch = 12

function dayTitle(time: number, today: Date) {
  const day = new Date(time)
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (day.toDateString() === today.toDateString()) return '今天'
  if (day.toDateString() === yesterday.toDateString()) return '昨天'
  return day.toLocaleDateString('zh-CN', {
    year: day.getFullYear() === today.getFullYear() ? undefined : 'numeric', month: 'long', day: 'numeric',
  })
}

function ActivityRow({ item, person }: { item: Entry; person: Props['person'] }) {
  const [expanded, expand] = useState(false)
  const Icon = icons[item.kind]
  const when = new Date(item.time)
  const note = item.members?.map(id => person(id, '')).filter(Boolean).join('、') || item.note?.trim()
  const long = note && (note.length > 110 || note.split('\n').length > 2)
  const actor = item.actor && person(item.actor, '')
  return (
    <div className="activity-row" data-kind={item.kind}>
      <span className="activity-symbol"><Icon size={15} /></span>
      <div>
        <div className="activity-event">
          <p>
            {actor && <strong>{actor}</strong>}
            <span>{item.action}</span>
            {item.members && item.members.length > 1 && <small>{item.members.length} 人</small>}
            {item.count && <small>{item.count} 次</small>}
          </p>
          <time dateTime={when.toISOString()} title={when.toLocaleString('zh-CN')}>
            {when.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}
          </time>
        </div>
        {note && <p className="activity-note-text" data-clamp={long && !expanded}>{note}</p>}
        {long && <button className="activity-expand" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? '收起' : '展开全文'}<ChevronDown size={13} />
        </button>}
      </div>
    </div>
  )
}

function Progress({ title, items, onOpen }: { title: string; items: string[]; onOpen: () => void }) {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1)
  const done = counts.get('done') ?? 0
  const labels: Record<string, string> = { ...planStages, paused: '已暂停' }
  return (
    <button className="activity-progress" onClick={onOpen} aria-label={'查看' + title}>
      <span className="activity-progress-title">
        <strong>{title}进度</strong>
        <span>已完成 {done} / {items.length}</span>
        <ChevronRight size={15} />
      </span>
      <span className="activity-meter" aria-hidden="true">
        <i style={{ width: (100 * done / items.length) + '%' }} />
      </span>
      <span className="activity-breakdown">
        {[...counts].map(([key, count]) => <span key={key} data-stage={key}>
          {title === '目标计划' ? labels[key] : phaseName(key)} {count}
        </span>)}
      </span>
    </button>
  )
}

export function ProjectActivity({ project, person, offline, onPlans, onTasks }: Props) {
  const [scope, setScope] = useState(scopes[0])
  const [limit, setLimit] = useState(batch)
  const today = new Date()
  const date = today.toLocaleDateString('sv-SE')
  const entries = projectActivity(project)
  const hasFilters = entries.some(item => item.kind === 'team') && entries.some(item => item.kind !== 'team')
  const shown = !hasFilters || scope === '全部' ? entries : entries.filter(item => (item.kind === 'team') === (scope === '团队变更'))
  const { plans = [], tasks = [] } = project
  const activeTasks = tasks.filter(t => t.status !== 'cancelled')
  const upcoming = activeTasks.filter(t => t.due && t.status !== 'done')
    .sort((a, b) => a.due!.localeCompare(b.due!)).slice(0, 3)
  return (
    <div className="project-activity">
      {(!!plans.length || !!activeTasks.length) && <div className="activity-summary-panel">
        <section className="activity-stats" aria-label="进度概览">
          {!!plans.length && <Progress title="目标计划" items={plans.map(p => p.stage)} onOpen={onPlans} />}
          {!!activeTasks.length && <Progress title="任务" items={activeTasks.map(t => t.status)} onOpen={() => onTasks()} />}
        </section>
        {!!upcoming.length && project.phase !== 'archived' && <section className="activity-upcoming">
          <h3><ListChecks size={16} />待办任务<small>按截止日期</small></h3>
          {upcoming.map(t => (
            <button key={t.id} onClick={() => onTasks(t.id)} title={t.title}>
              <span>{t.title}</span>
              <small>{t.assignee ? person(t.assignee) : '未指派'}</small>
              <time dateTime={t.due!} data-late={t.due! < date}>
                {t.due! < date && '逾期 '}{t.due === date ? '今天截止' : t.due}
              </time>
            </button>
          ))}
        </section>}
      </div>}
      <div className="activity-feed">
        <header>
          <h2>项目动态</h2>
          {hasFilters && <div role="group" aria-label="筛选动态">
            {scopes.map(label => <button key={label} aria-pressed={scope === label}
              onClick={() => { setScope(label); setLimit(batch) }}>{label}</button>)}
          </div>}
        </header>
        {offline && <p role="status" className="activity-offline">暂时无法获取最新动态，请联网后刷新项目。</p>}
        {!shown.length && !offline && <div className="project-empty">
          <span><History size={24} /></span>
          <strong>还没有项目动态</strong>
          <p>目标计划更新、成员变更和交付记录会显示在这里。</p>
        </div>}
        <ol>
          {shown.slice(0, limit).map((item, i) => (
            <li key={item.key}>
              {item.day !== shown[i - 1]?.day && <h3>{dayTitle(item.time, today)}</h3>}
              <ActivityRow item={item} person={person} />
            </li>
          ))}
        </ol>
        {shown.length > limit && <button className="project-btn activity-more" onClick={() => setLimit(limit + batch)}>
          查看更早动态<ChevronDown size={14} />
        </button>}
      </div>
    </div>
  )
}
