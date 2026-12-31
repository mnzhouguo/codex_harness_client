import { aiStates, taskKey, pendingDependencies, type Execution } from './taskExecution'
import { canManageProject, taskPriority, taskStatus, taskStatuses, type Project, type Task, type WorkSnapshot } from '@shared/models/project'
import { phaseName } from './Phase'
import { useAppStore } from '../../stores/app_store'

export type TaskRow = {
  title: string
  key: string
  task: Task
  project: Project
  plan: string
  person: string
  remaining: number | null
  late: boolean
  editable: boolean
  chat: boolean
  execution?: Execution
  waiting: number
}

export type Criteria = 'project' | 'plan' | 'assignee' | 'status' | 'priority' | 'due' | 'dependencies' | 'ai'
export const sorts = { default: '默认顺序', due: '截止日期', priority: '优先级', title: '任务名称', status: '状态' }
export const ranges = { open: '未完成', all: '全部任务', review: '待验收', done: '已完成', cancelled: '已取消', archived: '已归档' }
export const groupLabels = { ai: 'AI 进度', auto: '默认分组', none: '不分组', status: '状态', plan: '目标计划', assignee: '负责人', project: '所属项目', priority: '优先级', due: '截止日期' }
export const columnLabels = { context: '目标计划', owner: '负责人', status: '状态', priority: '优先级', due: '截止日期' }
export type Column = keyof typeof columnLabels
export type Layout<C extends string = Column, G extends string = keyof typeof groupLabels> = {
  board: boolean
  group: G
  density: '紧凑' | '标准' | '摘要'
  columns: C[]
  hidden: C[]
  widths: Partial<Record<C, number>>
}
export const defaultLayout: Layout = {
  board: false, group: 'auto', density: '标准',
  columns: Object.keys(columnLabels) as Column[], hidden: [], widths: {},
}

export function readLayout<C extends string, G extends string>(key: string, defaults: Layout<C,G>, groups: Record<G,string>): Layout<C,G> {
  try {
    const prefs = JSON.parse(localStorage.getItem(key) ?? 'null')
    const valid = (c: string) => defaults.columns.includes(c as C)
    if (prefs && Object.hasOwn(groups, prefs.group) && typeof prefs.board === 'boolean' &&
        ['紧凑', '标准', '摘要'].includes(prefs.density) && prefs.columns?.length === defaults.columns.length &&
        new Set(prefs.columns).size === prefs.columns.length && prefs.columns.every(valid) &&
        prefs.hidden?.every(valid) && prefs.widths && typeof prefs.widths === 'object' &&
        Object.entries(prefs.widths).every(([key,w]) => valid(key) && typeof w === 'number' && w >= 72 && w <= 320))
      return {board:prefs.board, group:prefs.group, density:prefs.density, columns:prefs.columns,
        hidden:prefs.hidden, widths:prefs.widths}
  } catch { /* 本地偏好异常时回到默认布局 */ }
  return defaults
}

export type View = Layout & {
  range: keyof typeof ranges
  mine: boolean
  late: boolean
  query: string
  filters: Partial<Record<Criteria, string>>
  sort: keyof typeof sorts
  reverse: boolean
  collapsed: string[]
}
export const initialView: View = {
  range: 'open', mine: false, late: false, query: '', filters: {}, sort: 'default',
  ...defaultLayout, reverse: false, collapsed: [],
}

export { taskKey }
export const dayString = () => new Date().toLocaleDateString('sv-SE')
export const unfinished = (task: Task) => !['done', 'cancelled'].includes(task.status)
export const planKey = (project: Project, id: string) => JSON.stringify([project.id, id])

export function taskRows(work: WorkSnapshot, today: string, project?: Project, executions?: Map<string, Execution>) {
  const names = new Map(work.people?.map(p => [p.id, p.fullName || p.name]))
  const person = (id: string) => names.get(id) || '未识别成员'
  const rows: TaskRow[] = []
  const now = Date.parse(today)
  for (const p of project ? [project] : work.projects ?? []) {
    const plans = new Map(p.plans?.map(plan => [plan.id, plan.title]))
    const manage = !work.error && canManageProject(p, work.me)
    for (const task of p.tasks ?? []) {
      const mine = !!work.me && task.assignee === work.me
      if (!project && !mine) continue
      const remaining = task.due ? (Date.parse(task.due) - now) / 86_400_000 : null
      rows.push({
        execution: executions?.get(taskKey(p.id,task.id)), waiting: pendingDependencies(p,task).length,
        title: task.title, key: taskKey(p.id, task.id), project: p, task, remaining,
        plan: task.rev == null ? '流程步骤' : plans.get(task.plan ?? '') || '未关联计划',
        person: task.assignee ? person(task.assignee) : '未指派',
        late: remaining != null && remaining < 0 && unfinished(task) && p.phase !== 'archived',
        editable: manage && taskStatuses(task).length > 0,
        chat: mine && !work.error && task.status !== 'cancelled' && p.phase !== 'archived',
      })
    }
  }
  return { rows, person }
}

export function inRange({ task, project }: TaskRow, range: View['range'], personal: boolean) {
  if (range === 'all') return true
  if (personal && project.phase === 'archived') return range === 'archived'
  const review = task.status === 'review' || task.status === 'share'
  if (range === 'open') return unfinished(task) && (!personal || !review)
  return range === 'review' ? review : task.status === range
}

export function dateGroup({ remaining, late }: TaskRow) {
  if (late) return '已逾期'
  if (remaining === null) return '未设置日期'
  if (remaining === 0) return '今天'
  if (remaining > 0 && remaining <= 7) return '接下来 7 天'
  return remaining < 0 ? '更早' : '更晚'
}

export function dateLabel({ task, remaining, late }: TaskRow, today: string) {
  if (!task.due || remaining == null) return '—'
  if (late) return '逾期 ' + -remaining + ' 天'
  if (remaining === 0) return '今天'
  if (remaining === 1) return '明天'
  const day = new Date(task.due + 'T00:00:00')
  if (remaining > 0 && remaining <= 6 - ((new Date(today + 'T00:00:00').getDay() + 6) % 7))
    return day.toLocaleDateString('zh-CN', { weekday: 'short' })
  const year = task.due.slice(0, 4) === today.slice(0, 4) ? '' : day.getFullYear() + '年'
  return year + (day.getMonth() + 1) + '月' + day.getDate() + '日'
}

export function matches(row: TaskRow, { filters: f, query }: View) {
  const { project, task, plan, person } = row
  if (f.project && f.project !== project.id || f.plan && f.plan !== planKey(project, task.plan ?? '') ||
      f.status && f.status !== phaseName(task.status) ||
      f.assignee && f.assignee !== (task.assignee ?? '-') ||
      f.priority && !f.priority.split(',').includes(task.priority ?? '') ||
      f.due && f.due !== dateGroup(row) ||
      f.ai && f.ai !== (row.execution?.label ?? '未发起') ||
      f.dependencies && (f.dependencies === '等待' ? !row.waiting : (f.dependencies === '有') !== !!task.dependencies?.length)) return false
  const term = query.trim().toLowerCase()
  return !term || [task.title, task.description, task.criteria, person, plan, project.title]
    .some(text => text?.toLowerCase().includes(term))
}

const priorities = Object.keys(taskPriority).reverse()
export function groupsFor(rows: TaskRow[], view: View, personal: boolean) {
  const group = view.board ? 'status' : view.group !== 'auto' ? view.group
    : personal && ['open', 'review'].includes(view.range) && view.sort === 'default' ? 'due' : 'none'
  const order = view.reverse ? -1 : 1
  if (group === 'due' || view.sort !== 'default') rows.sort(({task: a}, {task: b}) => {
    if (view.sort === 'title') return order * a.title.localeCompare(b.title, 'zh-CN')
    if (view.sort === 'status') return order * phaseName(a.status).localeCompare(phaseName(b.status), 'zh-CN')
    if (view.sort === 'priority') {
      if (!a.priority || !b.priority) return Number(!!b.priority) - Number(!!a.priority)
      return order * (priorities.indexOf(a.priority) - priorities.indexOf(b.priority))
    }
    if (!a.due || !b.due) return Number(!!b.due) - Number(!!a.due)
    return order * a.due.localeCompare(b.due)
  })
  const groups = new Map<string, { key: string; name: string; items: TaskRow[] }>()
  function ensure(key: string, name: string) {
    if (!groups.has(key)) groups.set(key, { key, name, items: [] })
    return groups.get(key)!
  }
  if (group === 'status') {
    for (const [key, name] of Object.entries(taskStatus)) ensure(key, name)
  } else if (group === 'ai') {
    for (const state of aiStates) ensure(state,state)
  } else if (group === 'priority') {
    for (const key of priorities) ensure(key, taskPriority[key as keyof typeof taskPriority])
  } else if (group === 'due') {
    for (const name of ['已逾期', '今天', '接下来 7 天', '更晚', '更早', '未设置日期']) ensure(name, name)
  }
  for (const row of rows) {
    const { task, project } = row
    const ai = row.execution?.label ?? '未发起'
    const bucket = group === 'ai' ? ensure(ai,ai) : group === 'status' ? ensure(task.status, phaseName(task.status))
      : group === 'priority' ? ensure(task.priority ?? '', task.priority ? taskPriority[task.priority] : '无优先级')
      : group === 'assignee' ? ensure(task.assignee ?? '', row.person)
      : group === 'project' ? ensure(project.id, project.title)
      : group === 'plan' ? ensure(planKey(project, task.plan ?? ''), (personal ? project.title + ' · ' : '') + row.plan)
      : group === 'due' ? ensure(dateGroup(row), dateGroup(row)) : ensure('', '')
    bucket.items.push(row)
  }
  return [...groups.values()].filter(g => view.board || g.items.length)
}

export type TaskGroup = ReturnType<typeof groupsFor>[number]

export function canMove(row: TaskRow, status: string) {
  return row.editable && row.task.status !== status && taskStatuses(row.task).some(s => s === status)
}

export function resetFilters(view: View, range: View['range']): View {
  return { ...view, filters: {}, query: '', mine: false, late: false, range, collapsed: [] }
}

export async function saveTask(project: Project, data: Partial<Task>) {
  const { id } = await window.api.workRequest({
    op: 'save_task', project: project.id, id: data.id, rev: data.rev, title: data.title,
    plan: data.plan, assignee: data.assignee, days: data.days ?? 1, priority: data.priority ?? 'normal',
    due: data.due, status: data.status, criteria: data.criteria, description: data.description,
    dependencies: data.dependencies ?? [],
  }) as { id: string }
  // 保存响应有时早于状态推送，主进程已回读云端，只需补取当前快照。
  const { work } = useAppStore.getState()
  const saved = work.projects?.find(p => p.id === project.id)?.tasks?.find(t => t.id === id)
  if (id && (!saved || saved.rev === data.rev)) {
    const snapshot = await window.api.getState().catch(() => null)
    if (snapshot && work === useAppStore.getState().work && snapshot.work.me === work.me)
      useAppStore.setState({ work: snapshot.work })
  }
  return id
}

export function taskError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return /fetch failed|timeout/i.test(message) ? '暂时无法确认云端结果，请刷新项目核对后再试。' : message.replace(/^.*Error: /, '')
}
