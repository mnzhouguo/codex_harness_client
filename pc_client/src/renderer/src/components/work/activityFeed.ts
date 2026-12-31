import type { Plan, Project } from '@shared/models/project'

type Event = NonNullable<Project['events']>[number]

export type Entry = {
  plan?: Plan
  events?: Event[]
  key: string
  kind: 'project' | 'team' | 'delivery' | 'plan' | 'file' | 'attention'
  actor?: string
  action: string
  note?: string
  time: number
  day: string
  count?: number
  members?: string[]
  checks?: {key:string; label:string}[]
}

const dateKey = (time: number) => new Date(time).toLocaleDateString('sv-SE')

function describe({ op, detail: d }: Event, project: Project): Pick<Entry, 'action' | 'note' | 'kind' | 'members' | 'checks'> | undefined {
  switch (op) {
    case 'create': return { kind: 'project', action: '创建项目' }
    case 'archive': return { kind: 'project', action: '归档了项目' }
    case 'restore': return { kind: 'project', action: '恢复了项目' }
    case 'configure': return { kind: 'project', action: '更新了执行流程' }
    case 'authorize': return { kind: 'project', action: '批准项目执行' }
    case 'member_add':
    case 'member_remove':
      if (d?.member) return { kind: 'team', action: op === 'member_add' ? '添加了成员' : '移除了成员', members: [d.member] }
      return
    case 'members':
      if (Array.isArray(d?.members) && d.members.length) return { kind: 'team', action: '更新了成员名单', members: d.members }
      return
    case 'capabilities':
      if (typeof d?.enabled === 'boolean')
        return { kind: 'team', action: d.enabled ? '更新了 AI 能力授权' : '停用了 AI 能力' }
      return
    case 'claim': return { kind: 'project', action: '开始执行项目' }
    case 'finish':
      if (d?.phase === 'failed') return { kind: 'attention', action: '执行失败', note: d.report }
      return { kind: 'delivery', action: '完成了本次执行', note: d?.report }
    case 'upload':
      return { kind: 'file', action: d?.kind === 'evidence' ? '上传了验收材料' : '提交了交付文件',
        note: project.files?.find(file => file.id === d?.id)?.filename }
    case 'verify': {
      const results = Array.isArray(d?.results) ? d.results : []
      const checks = [['pass', '通过'], ['fail', '未通过'], ['missing', '待补充']]
        .flatMap(([key, label]) => {
          const n = results.filter(value => value === key).length
          return n ? [{key,label:label + ' ' + n + ' 项'}] : []
        })
      return { kind: checks.some(c => c.key !== 'pass') ? 'attention' : 'delivery',
        action: '提交了验证结果', checks, note: [checks.map(c => c.label).join(' · '), d?.report].filter(Boolean).join('\n') }
    }
    case 'accept': return { kind: 'delivery', action: '验收通过' }
    case 'return': return { kind: 'attention', action: '退回整改', note: d?.reason }
  }
}

// 动态仅使用团队服务能确认的时间和内容。目标计划只有最后一次更新时间，任务快照没有操作时间。
export function projectActivity(project: Project) {
  const entries: Entry[] = []
  const events = [...(project.events ?? [])].sort((a, b) => b.created - a.created || b.rev - a.rev)
  for (const event of events) {
    const item = describe(event, project)
    if (!item || !event.created || !Number.isFinite(new Date(event.created).getTime())) continue
    const day = dateKey(event.created)
    const last = entries.at(-1)
    if (item.kind === 'team' && last?.action === item.action && last.actor === event.actor && last.day === day) {
      last.events?.push(event)
      if (last.members && item.members) last.members = [...new Set([...last.members, ...item.members])]
      else last.count = (last.count ?? 1) + 1
      continue
    }
    entries.push({ ...item, key: 'event-' + event.rev, time: event.created, day, actor: event.actor, events: [event] })
  }
  for (const plan of project.plans ?? []) {
    if (!plan.updated || !Number.isFinite(new Date(plan.updated).getTime())) continue
    entries.push({ plan, key: 'plan-' + plan.id, time: plan.updated, day: dateKey(plan.updated), kind: 'plan',
      action: plan.rev === 0 ? '新建目标计划' : '更新目标计划', note: plan.title })
  }
  return entries.sort((a, b) => b.time - a.time)
}

export type Person = (id: string, fallback?: string) => string
export const categories = {project:'项目操作', plan:'目标计划', file:'文件提交', delivery:'执行与验收', attention:'异常记录', team:'团队变更'}
export const scopes = ['全部动态', '项目进展', '团队变更', '异常记录'] as const
export const periods = ['今天', '近 7 天', '近 30 天'] as const
export const grouping = {day:'日期', kind:'动态类型', actor:'操作人'}
export const layout = {list:false, overview:true, group:'day' as keyof typeof grouping, density:'标准'}
export const filters = {query:'', scope:'全部动态' as typeof scopes[number], kind:'', actor:'', period:''}
export const pageSize = 20
export const initialActivity = {
  ...layout, ...filters, oldest:false, limit:pageSize, collapsed:[] as string[],
  pending:'全部', mine:false, summaryOpen:false,
}
export type ActivityView = typeof initialActivity

export function activityRows(project:Project, person:Person) {
  return projectActivity(project).map(item => {
    const by = item.actor ? person(item.actor) : ''
    const note = item.members?.map(id => person(id)).join('、') || item.note?.trim() || ''
    return {...item, by, note}
  })
}
export type Activity = ReturnType<typeof activityRows>[number]

export function inScope(item:Activity, scope:ActivityView['scope']) {
  if (scope === '异常记录') return item.kind === 'attention'
  if (scope === '团队变更') return item.kind === 'team'
  return scope === '全部动态' || (item.kind !== 'team' && item.kind !== 'attention')
}

export function filterActivity(rows:Activity[], view:ActivityView, today:string) {
  const {kind, actor, period, query} = view
  const term = query.trim().toLowerCase()
  const from = new Date(today + 'T00:00:00')
  from.setDate(from.getDate() - (period === '近 30 天' ? 29 : period === '近 7 天' ? 6 : 0))
  return rows.filter(row => {
    if (kind && row.kind !== kind || actor && row.actor !== actor ||
        period && (row.time < from.getTime() || row.day > today)) return false
    return !term || [row.by,row.action,row.note,row.day,categories[row.kind]].some(value => value.toLowerCase().includes(term))
  })
}

export function dayTitle(day:string, today:string) {
  const date = new Date(day + 'T00:00:00')
  const yesterday = new Date(today + 'T00:00:00')
  yesterday.setDate(yesterday.getDate() - 1)
  const prefix = day === today ? '今天' : day === dateKey(yesterday.getTime()) ? '昨天' : ''
  const label = date.toLocaleDateString('zh-CN',{
    year:day.slice(0,4) !== today.slice(0,4) ? 'numeric' : undefined,month:'long',day:'numeric',weekday:'short',
  })
  return {prefix, label}
}

export type ActivityGroup = {key:string; title:string; subtitle?:string; total:number; items:Activity[]}
export function groupActivity(rows:Activity[], group:ActivityView['group'], today:string, limit:number) {
  const groups = new Map<string,ActivityGroup>()
  for (const [index,item] of rows.entries()) {
    const key = item[group] ?? ''
    if (index >= limit) {
      const loaded = groups.get(key)
      if (loaded) loaded.total++
      continue
    }
    if (!groups.has(key)) {
      const day = group === 'day' ? dayTitle(item.day,today) : undefined
      const title = day ? day.prefix || day.label : group === 'kind' ? categories[item.kind] : item.by || '未记录操作人'
      groups.set(key,{key,title,subtitle:day?.prefix ? day.label : '',total:0,items:[]})
    }
    const current = groups.get(key)!
    current.items.push(item)
    current.total++
  }
  return [...groups.values()]
}
