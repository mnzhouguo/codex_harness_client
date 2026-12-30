import type { Conversation, ConversationEnvironment, ProjectContext } from '../../shared/models/conversation'
import type { WorkSnapshot } from '../../shared/models/project'
import { isProjectMember } from '../project/team_client'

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
  const { cwd, expertRole, expertEmployeeId, expertNickname, expertSystemPrompt, expertSkillRoots, ...chat } =
    record
  const env = chat.environment
  const project = env?.project
  // 仅恢复专家引用，实际内容和项目权限在发送时重新核验。
  if (project) {
    const {
      projectId,
      projectTitle,
      taskId,
      taskTitle,
      expertIds = [],
      skillIds = [],
      connectorIds = [],
    } = project
    const selected = env.expertEmployeeId && expertIds.includes(env.expertEmployeeId)
    chat.environment = {
      cwd: env.cwd ?? '',
      model: env.model,
      providerId: env.providerId,
      knowledgeBaseLabel: '',
      expertSkillRoots: [],
      expertEmployeeId: selected ? env.expertEmployeeId : undefined,
      localExpert: !selected ? env.localExpert : undefined,
      projectDirectory: env.projectDirectory,
      project: { projectId, projectTitle, taskId, taskTitle, expertIds, skillIds, connectorIds },
    }
  }
  return {
    id: chat.id,
    title: chat.title,
    approvalMode: chat.approvalMode === 'auto' ? 'auto' : 'ask',
    messages: chat.messages,
    updatedAt: chat.updatedAt,
    pinned: chat.pinned,
    unreadRunId: chat.unreadRunId,
    connectorChoices: chat.connectorChoices,
    archived: chat.archived,
    engine: 'codex',
    codexKernel: chat.codexKernel === 'installed' ? 'installed' : 'custom',
    installedModelOverride: chat.codexKernel === 'installed' && typeof chat.installedModelOverride === 'string'
      ? chat.installedModelOverride.trim() || undefined : undefined,
    openFilePath: chat.openFilePath,
    ownerId: chat.ownerId ?? 'signed-out',
    workspaceId: chat.workspaceId ?? workspaceId,
    origin: chat.origin?.replace(/\/+$/, '') ?? origin,
    threadId: null,
    environment: chat.environment ?? {
      ...defaults,
      cwd: cwd?.trim() || defaults.cwd,
      expertRole,
      expertEmployeeId,
      expertNickname,
      expertSystemPrompt,
      expertSkillRoots: expertSkillRoots ?? [],
    },
  }
}

function projectScope(work: WorkSnapshot, owner: string, projectId: string, taskId?: string) {
  if (work.error || !owner || work.me !== owner) throw new Error('无法确认项目身份，请刷新项目后重试')
  const project = work.projects?.find((p) => p.id === projectId)
  if (!project || !isProjectMember(project, owner)) throw new Error('项目不存在或你已不在项目中')
  if (project.phase === 'archived') throw Error('项目已归档')
  const task = taskId ? project.tasks?.find((t) => t.id === taskId) : undefined
  if (taskId && task?.assignee !== owner) throw new Error('任务不存在或已转派给其他成员')
  if (task?.status === 'cancelled') throw Error('任务已取消，请恢复任务后再发起对话')
  const context: ProjectContext = {
    projectId,
    projectTitle: project.title,
    taskId,
    taskTitle: task?.title,
    expertIds: (project.experts ?? []).filter(e => !task?.experts || task.experts.some(t => t.id === e.id)).map(e => e.id),
    skillIds: (project.skills ?? []).filter(id => !task?.skills || task.skills.includes(id)),
    connectorIds: (project.connectors ?? []).filter(id => !task?.connectors || task.connectors.includes(id)),
  }
  return { context, project, task }
}

// 历史对话只提供项目、任务和已选专家的标识。展示时按当前成员权限重新取值。
export function projectChatView(chat: Conversation, work: WorkSnapshot): Conversation {
  const env = chat.environment
  const ref = env.project
  if (!ref) return chat
  let project: ProjectContext
  try {
    project = projectScope(work, chat.ownerId, ref.projectId, ref.taskId).context
  } catch {
    project = { ...ref, expertIds: [], skillIds: [], connectorIds: [] }
  }
  const selected = env.expertEmployeeId
  const expertRole = selected && project.expertIds.includes(selected)
    ? work.agents?.find(agent => agent.id === selected)?.role : undefined
  return { ...chat, environment: { ...env, project, expertRole } }
}

export function resolveProject(work: WorkSnapshot, owner: string, projectId: string, taskId?: string) {
  const { context, project, task } = projectScope(work, owner, projectId, taskId)
  const description = JSON.stringify({
    project: project.title,
    goal: project.goal,
    task: task?.title,
    plan: task?.plan ? project.plans?.find(p => p.id === task.plan)?.title : undefined,
    description: task?.description,
    due: task?.due,
    priority: task?.priority,
    criteria: task?.criteria ?? project.criteria,
  })
  return { context, description }
}
