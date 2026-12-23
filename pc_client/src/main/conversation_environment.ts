import type { Conversation, ConversationEnvironment, ProjectContext } from '../shared/models/conversation'
import { isProjectMember, type WorkData } from './team_client'

type Legacy = Omit<Conversation, 'environment'> &
  Partial<ConversationEnvironment> & {
    environment?: ConversationEnvironment
  }

export function restoreConversation(
  record: Legacy,
  defaults: ConversationEnvironment,
  workspaceId: number,
  origin: string,
): Conversation {
  const {
    cwd,
    expertRole,
    expertEmployeeId,
    expertNickname,
    expertSystemPrompt,
    expertPackageVersion,
    expertSkillRoots,
    ...chat
  } = record
  return {
    ...chat,
    ownerId: chat.ownerId ?? 'signed-out',
    workspaceId: chat.workspaceId ?? workspaceId,
    origin: chat.origin ?? origin,
    threadId: null,
    environment: chat.environment ?? {
      ...defaults,
      cwd: cwd?.trim() || defaults.cwd,
      expertRole,
      expertEmployeeId,
      expertNickname,
      expertSystemPrompt,
      expertPackageVersion,
      expertSkillRoots: expertSkillRoots ?? [],
    },
  }
}

type Project = {
  capabilityVersion?: number | null
  id: string
  title: string
  goal: string
  members: string[]
  tasks: {
    id: string
    title: string
    criteria: string
    assignee: string
    skills?: string[]
    connectors?: string[]
    experts?: { id: string }[]
  }[]
  experts: { id: string }[]
  skills: string[]
  connectors: string[]
}

export function resolveProject(work: WorkData, owner: string, projectId: string, taskId?: string) {
  if (work.error || !owner || work.me !== owner) throw new Error('无法确认项目身份，请刷新项目后重试')
  const project = (work.projects as Project[]).find((p) => p.id === projectId)
  if (!project || !isProjectMember(project, owner)) throw new Error('项目不存在或你已不在项目中')
  if (project.capabilityVersion !== undefined && project.capabilityVersion !== 1)
    throw Error('项目能力已停用或版本不兼容，请联系负责人')
  const task = taskId ? project.tasks.find((t) => t.id === taskId) : undefined
  if (taskId && task?.assignee !== owner) throw new Error('任务不存在或已转派给其他成员')
  const context: ProjectContext = {
    projectId,
    capabilityVersion: project.capabilityVersion,
    projectTitle: project.title,
    taskId,
    taskTitle: task?.title,
    expertIds: (task?.experts ?? project.experts ?? []).map((e) => e.id),
    skillIds: [...(task?.skills ?? project.skills ?? [])],
    connectorIds: [...(task?.connectors ?? project.connectors ?? [])],
  }
  const description = JSON.stringify({
    project: project.title,
    goal: project.goal,
    task: task?.title,
    criteria: task?.criteria,
  })
  return { context, description }
}
