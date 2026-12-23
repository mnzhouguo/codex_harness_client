import type { Asset } from '@shared/models/project_asset'
import { FolderClosed } from 'lucide-react'

export function ProjectFolder() {
  return (
    <span className="project-folder" aria-hidden="true">
      <FolderClosed size={23} strokeWidth={1.55} />
    </span>
  )
}

export function projectDate(value: unknown) {
  if (!value) return ''
  const date = new Date(typeof value === 'number' ? value : String(value))
  if (!Number.isFinite(date.getTime())) return ''
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

type Artifact = { id: string; filename: string; digest: string; kind: string }
export type Project = {
  capabilityVersion: number | null
  id: string
  title: string
  goal: string
  criteria: string[]
  rev: number
  phase: string
  agent: string
  connectors: string[]
  experts: { id: string }[]
  plans?: Plan[]
  canManage?: boolean
  owner: string
  developer: string
  tester: string
  approved: boolean
  members: string[]
  tasks: { id: string; title: string; assignee: string; status: string }[]
  events: {
    op: string
    actor: string
    rev: number
    created: number
    detail: {
      planner?: string
      match?: string
      enabled?: boolean
      digest?: string
      assessment?: { reason: string }[]
      report?: string
      reason?: string
      results?: string[]
      device?: string
      system?: string
    }
  }[]
  files: Artifact[]
  assets?: Asset[]
  assetStatus?: string
  assetConflict?: { count: number; last: string }
}

type Plan = {
  id: string
  title: string
  stage: string
  assignee?: string
  due?: string
  description?: string
}
export function projectPlans(project: Project): Plan[] {
  if (project.plans?.length) return project.plans
  return project.tasks.map((task) => ({
    ...task,
    stage:
      task.status === 'done'
        ? 'done'
        : ['paused', 'failed', 'interrupted'].includes(task.status)
          ? 'paused'
          : ['running', 'share', 'test', 'review'].includes(task.status)
            ? 'doing'
            : 'todo',
  }))
}
