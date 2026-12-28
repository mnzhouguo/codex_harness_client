import { randomUUID } from 'node:crypto'
import { config } from '../../core/client_config'
import { canManageProject, taskPriority, taskStatuses, type WorkSnapshot } from '../../shared/models/project'
import { isProjectMember, type TeamClient, type WorkData } from './team_client'

function required(value: unknown, label: string, max: number) {
  if (typeof value !== 'string' || !value.trim()) throw Error('请填写' + label)
  if (value.trim().length > max) throw Error(label + '不能超过 ' + max + ' 个字')
  return value.trim()
}

export async function saveProjectTask(
  team: TeamClient,
  work: WorkSnapshot,
  body: WorkData,
  current: () => boolean,
) {
  const project = work.projects?.find(p => p.id === body.project)
  if (!project || !isProjectMember(project, work.me) || !canManageProject(project, work.me))
    throw Error('当前项目不允许修改任务')
  if (work.error) throw Error('请先刷新项目，确认云端任务已加载')
  const { id, rev, plan, status, priority, assignee, days, due, dependencies = [] } = body
  const old = project.tasks?.find(t => t.id === id)
  if ((id !== undefined || rev !== undefined) && (!old || !Number.isSafeInteger(rev) || old.rev !== rev))
    throw Error('任务已变化，请刷新后重新查看')
  if (!project.plans?.some(p => p.id === plan)) throw Error('请选择本项目的计划')
  if (typeof status !== 'string' || !taskStatuses(old).some(s => s === status)) throw Error('不允许的任务状态转换')
  if (typeof priority !== 'string' || !Object.hasOwn(taskPriority, priority)) throw Error('优先级无效')
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 365) throw Error('工期须为 1 至 365 天')
  if (assignee && (typeof assignee !== 'string' || !project.members?.includes(assignee) ||
      work.people?.some(p => p.id === assignee && p.disabled))) throw Error('请选择有效的项目成员')
  if (due && (typeof due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(due))) throw Error('截止日期无效')
  if (!Array.isArray(dependencies) || dependencies.length > 60 ||
      dependencies.some(dep => dep === id || !project.tasks?.some(t => t.id === dep && t.rev != null)))
    throw Error('请选择本项目的其他任务作为前置任务')

  const title = required(body.title, '任务名称', 160)
  const criteria = required(body.criteria, '验收标准', 1000)
  const description = body.description || old?.description ? required(body.description, '任务说明', 2000) : undefined
  const task = { id, title, plan, status, criteria, days, priority, assignee: assignee || null,
    due: due || null, description, dependencies }

  // 手工表单只提交单条任务。预览和执行必须使用同一身份、项目和操作会话。
  const thread = randomUUID()
  const version = project.ontology?.version ?? config.ontology.teamVersion
  async function call(tool: string, input: WorkData) {
    const scope = { project: body.project, thread, tool }
    const { ticket } = await team.request({ op: 'ontology_ticket', ...scope, previewId: input.previewId })
    if (!ticket || !current()) throw Error('登录身份已变化，请重新打开项目')
    return team.request({ op: 'ontology', ...scope, input, ticket, version })
  }

  const preview = await call('preview_action', { action: 'ApplyProjectPlan', tasks: [task] })
  const { previewId, changes } = preview
  const change = Array.isArray(changes) && changes.length === 1 && changes[0]
  if (!current() || typeof previewId !== 'string' || !previewId || change?.kind !== 'Task' ||
      !change.id || change.after?.id !== change.id || change.after.plan !== plan ||
      (old ? change.id !== old.id || change.before?.rev !== rev : change.before != null))
    throw Error('云端任务已变化，请刷新后重新查看')
  const result = await call('execute_action', { previewId })
  if (result.receipt !== previewId) throw Error('无法确认云端结果，请刷新项目后核对')
  return { id: change.id }
}
