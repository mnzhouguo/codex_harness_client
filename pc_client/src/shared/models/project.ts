import type { Asset } from './project_asset'

export const taskPriority = { low: '低', normal: '普通', high: '高', urgent: '紧急' }
export const taskStatus = { todo: '待处理', doing: '执行中', review: '待验收', done: '已完成', cancelled: '已取消' }
export type TaskStatus = keyof typeof taskStatus
const transitions: Record<TaskStatus, TaskStatus[]> = {
  todo: ['doing', 'cancelled'],
  doing: ['review', 'todo', 'cancelled'],
  review: ['done', 'doing', 'cancelled'],
  done: ['doing'],
  cancelled: ['todo'],
}

export function taskStatuses(task?: Task): TaskStatus[] {
  if (!task) return ['todo']
  if (!Number.isSafeInteger(task.rev) || !Object.hasOwn(transitions, task.status)) return []
  const status = task.status as TaskStatus
  return [status, ...transitions[status]]
}

export type Task = {
  id: string
  rev?: number
  plan?: string
  title: string
  assignee: string | null
  status: string
  description?: string
  days?: number
  due?: string | null
  priority?: keyof typeof taskPriority
  dependencies?: string[]
  criteria?: string
  skills?: string[]
  connectors?: string[]
  experts?: { id: string }[]
}

export type OntologyMode = 'auto' | 'off' | 'team' | 'bridge'

export function projectOntology(project: Project | undefined, mode: OntologyMode = 'auto', connector?: string) {
  if (!project || project.phase === 'archived' || mode === 'off') return
  const enabled = project.ontology?.enabled ?? project.ontologyEnabled
  if (enabled === false) return
  if (mode === 'bridge' || mode === 'team') return mode
  if (enabled || (connector && project.connectors?.includes(connector))) return 'team'
}

export type Project = {
  ontologyEnabled?: boolean
  ontology?: { enabled?: boolean; version?: string }
  id: string
  title: string
  goal?: string
  criteria?: string[]
  phase?: string
  knowledge?: string
  connectors?: string[]
  skills?: string[]
  experts?: { id: string }[]
  plans?: Plan[]
  canManage?: boolean
  owner?: string
  developer?: string
  tester?: string
  members?: string[]
  tasks?: Task[]
  events?: {
    op: string
    actor: string
    rev: number
    created: number
    detail?: {
      phase?: string
      member?: string
      members?: string[]
      enabled?: boolean
      kind?: string
      id?: string
      report?: string
      reason?: string
      results?: string[]
    }
  }[]
  files?: { id: string; filename: string }[]
  created?: number
  updatedAt?: number
  assets?: Asset[]
  assetStatus?: string
  assetConflict?: { count: number; last: string }
}

export const planStages = { todo: '待开始', doing: '进行中', review: '待验收', done: '已完成' }
export type PlanStage = keyof typeof planStages

export function canManageProject(project: Project, me?: string) {
  return !!me && project.phase !== 'archived' && (project.canManage ?? project.owner === me)
}

export type Plan = {
  id: string
  rev?: number
  updated?: number
  title: string
  stage: PlanStage | 'paused'
  assignee?: string | null
  due?: string | null
  description?: string
}
export type WorkSnapshot = {
  agents?: { id: string; role: string }[]
  catalog?: {
    skills: Record<string, { name: string; description: string }>
    connectors: Record<string, { name: string }>
  }
  account?: { name: string; avatarUrl?: string; workspaceName?: string; canCreate: boolean; admin: boolean }
  people?: {
    id: string
    name: string
    fullName?: string | null
    position?: string | null
    external?: boolean
    disabled?: boolean
  }[]
  me?: string
  projects?: Project[]
  error?: string | null
}
