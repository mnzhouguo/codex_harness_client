import type { Project, Plan } from '@shared/models/project'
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

export function projectPlans(project: Project): Plan[] {
  if (project.plans?.length) return project.plans
  return (project.tasks ?? []).map((task) => ({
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
