import { planStages, type Plan, type Project, type Task } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { projectPlans } from './ProjectDetails'
import { needsInput, taskKey, type Execution } from './taskExecution'
import type { Layout } from './taskListModel'

export const stages = {...planStages,paused:'已暂停'}
export const planColumns = {owner:'负责人',status:'状态',due:'截止日期',progress:'任务进度'}
export const planGroups = {none:'不分组',status:'状态',owner:'负责人',due:'截止日期',progress:'任务进度'}
export const planSorts = {default:'默认顺序',due:'截止日期',title:'计划名称',progress:'任务进度',updated:'更新时间'}
export type PlanColumn = keyof typeof planColumns
export type PlanLayout = Layout<PlanColumn, keyof typeof planGroups>
export const planLayout: PlanLayout = {
  board:true, group:'none', density:'标准', columns:Object.keys(planColumns) as PlanColumn[], hidden:[], widths:{},
}
export const planFilters = {query:'',mine:false,late:false,status:'',owner:'',progress:''}
export type PlanView = PlanLayout & typeof planFilters & {
  sort:keyof typeof planSorts
  reverse:boolean
  collapsed:string[]
}
export const defaultPlanView: PlanView = {...planLayout,...planFilters,sort:'default',reverse:false,collapsed:[]}
export const columnKeys = Object.keys(planStages) as (keyof typeof planStages)[]

export function planRows(project:Project, person:(id:string) => string, writable:boolean, today:string,
  ai:Map<string,Execution>, moving?:Plan) {
  const byPlan = new Map<string,Task[]>()
  for (const task of project.tasks ?? []) {
    if (!task.plan) continue
    if (!byPlan.has(task.plan)) byPlan.set(task.plan,[])
    byPlan.get(task.plan)!.push(task)
  }
  const fallback = !project.plans?.length
  return projectPlans(project).map(original => {
    const plan = moving && moving.id === original.id && moving.rev === original.rev ? moving : original
    const tasks = byPlan.get(plan.id) ?? []
    const active = tasks.filter(t => t.status !== 'cancelled')
    const total = active.length
    const done = active.filter(t => t.status === 'done').length
    const overdue = active.filter(t => t.status !== 'done' && t.due && t.due < today).length
    const review = active.filter(t => t.status === 'review').length
    let attention = 0, running = 0
    for (const task of active) {
      const state = ai.get(taskKey(project.id,task.id))
      if (!state?.live) continue
      if (needsInput(state.label)) attention++
      else running++
    }
    return {
      key:plan.id, title:plan.title, plan, tasks, done, total, overdue, review, attention, running,
      progress:!total ? '无有效任务' : total === done ? '全部完成' : '未全部完成',
      ratio:total ? done / total : -1,
      owner:plan.assignee ? person(plan.assignee) : '未指派',
      late:!!plan.due && plan.stage !== 'done' && plan.due < today,
      editable:!fallback && writable && plan.stage !== 'paused' && Number.isSafeInteger(plan.rev),
    }
  })
}
export type PlanRow = ReturnType<typeof planRows>[number]

export function groupPlans(rows: PlanRow[], view:PlanView, today:string) {
  const {sort,reverse,board,group} = view
  const direction = reverse ? -1 : 1
  if (sort !== 'default') rows.sort((a,b) => {
    if (sort === 'title') return direction * a.title.localeCompare(b.title,'zh-CN')
    if (sort === 'progress') return direction * (b.ratio - a.ratio)
    if (sort === 'updated') return direction * ((b.plan.updated ?? 0) - (a.plan.updated ?? 0))
    if (!a.plan.due || !b.plan.due) return Number(!!b.plan.due) - Number(!!a.plan.due)
    return direction * a.plan.due.localeCompare(b.plan.due)
  })
  const groups = new Map<string,{key:string;name:string;items:PlanRow[]}>()
  function bucket(key:string,name:string) {
    if (!groups.has(key)) groups.set(key,{key,name,items:[]})
    return groups.get(key)!
  }
  if (board || group === 'status') {
    for (const stage of columnKeys) bucket(stage,stages[stage])
  }
  if (group === 'due' && !board) {
    for (const name of ['已逾期','今天','以后','更早','未排期']) bucket(name,name)
  }
  for (const row of rows) {
    const {plan} = row
    const due = !plan.due ? '未排期' : row.late ? '已逾期' : plan.due === today ? '今天' : plan.due < today ? '更早' : '以后'
    const item = board || group === 'status' ? bucket(plan.stage,stages[plan.stage])
      : group === 'owner' ? bucket(plan.assignee ?? '',row.owner)
      : group === 'due' ? bucket(due,due)
      : group === 'progress' ? bucket(row.progress,row.progress) : bucket('','')
    item.items.push(row)
  }
  return [...groups.values()].filter(g => board || g.items.length)
}

export async function savePlan(project:Project, fields:Partial<Plan>, original?:Plan, remove = false) {
  const {title,stage,due,description,assignee} = {...original,...fields}
  const result = await window.api.workRequest({
    op:remove ? 'delete_plan' : 'save_plan', project:project.id,
    ...(!remove && {title,stage,due,description,assignee}),
    ...(original && {id:original.id,rev:original.rev}),
  }) as {id?:string} | undefined
  const {work} = useAppStore.getState()
  const id = original?.id ?? result?.id
  const current = work.projects?.find(p => p.id === project.id)?.plans?.find(p => p.id === id)
  if (id && (!original ? !current : current?.rev === original.rev)) {
    const snapshot = await window.api.getState?.().catch(() => null)
    if (snapshot && work === useAppStore.getState().work && snapshot.work.me === work.me)
      useAppStore.setState({work:snapshot.work})
  }
  return id
}
