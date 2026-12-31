import { callOntology } from '../conversation/ontology_mcp'
import { randomUUID } from 'node:crypto'
import { canManageProject, taskPriority, taskStatuses, type WorkSnapshot } from '../../shared/models/project'
import { isProjectMember, type TeamClient, type WorkData } from './team_client'

type FormBridge = { bridgeUrl: string; keyFile: string; connector?: { id: string; revision: number } }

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
  bridge: FormBridge,
) {
  const project = work.projects?.find(p => p.id === body.project)
  if (!project || !isProjectMember(project, work.me) || !canManageProject(project, work.me))
    throw Error('当前项目不允许修改任务')
  if (work.error) throw Error('请先刷新项目，确认云端任务已加载')
  const { id, rev, plan, status, priority, assignee, days, due, dependencies = [] } = body
  const old = project.tasks?.find(t => t.id === id)
  if ((id !== undefined || rev !== undefined) && (!old || !Number.isSafeInteger(rev) || old.rev !== rev))
    throw Error('任务已变化，请刷新后重新查看')
  if (!project.plans?.some(p => p.id === plan)) throw Error('请选择本项目的目标计划')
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

  return submitForm(team, project.id, 'save_task', task, rev, current, bridge)
}

export async function submitForm(
  team: TeamClient, project: string, operation: string, record: WorkData, rev: unknown,
  current: () => boolean, bridge: FormBridge,
) {
  if (!bridge.connector && (!bridge.bridgeUrl || !bridge.keyFile)) throw Error('请先配置本体 MCP 服务')
  const thread = randomUUID()
  async function call(tool: string, input: WorkData) {
    if (!current()) throw Error('项目本体未启用或登录身份已变化')
    const scope = { project, thread, tool }
    if (bridge.connector) {
      const { result } = await team.request({ op: 'project_mcp', ...scope, input, confirmed: true,
        connector: bridge.connector.id, revision: bridge.connector.revision, previewId: input.previewId })
      if (!current()) throw Error('登录身份已变化，请重新打开项目')
      return result as Record<string, any>
    }
    const { ticket } = await team.request({ op: 'ontology_ticket', ...scope, previewId: input.previewId })
    if (!ticket || !current()) throw Error('登录身份已变化，请重新打开项目')
    const result = await callOntology(tool, { project, thread, input, ticket }, bridge)
    if (!current()) throw Error('登录身份已变化，请重新打开项目')
    return result
  }

  const capabilities = await call('list_actions', {})
  const managed = !!capabilities.guide?.model
  const form = managed && operation.startsWith('save_')
    ? operation.replace('save_', record.id ? 'update_' : 'create_') : operation
  const binding = capabilities.guide?.bindings?.[form]
  if (!binding || !binding.action || !binding.kind || !Object.hasOwn(capabilities.actions ?? {}, binding.action))
    throw Error('当前本体未提供表单动作')
  const { collection, action, kind } = binding
  const remove = operation === 'delete_plan'
  if (!remove && (typeof collection !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(collection) || collection === 'action'))
    throw Error('本体表单绑定无效')
  const versioned = managed && record.id ? { rev } : {}
  const input = remove ? { action, id: record.id, ...versioned }
    : { action, [collection]: [{ ...record, ...versioned }] }
  if (managed && (!bridge.connector || !capabilities.version ||
      !capabilities.guide.contracts?.some((c: any) => c.action === action && c.form === form && c.kind === kind)))
    throw Error('请重新读取云端本体动作契约')
  const { previewId, changes, committed, version } = await call('preview_action', input)
  const change = Array.isArray(changes) && changes.length === 1 && changes[0]
  if (committed !== false || version !== capabilities.version || typeof previewId !== 'string' || !previewId ||
      change?.kind !== kind || !change.id ||
      (record.id ? change.id !== record.id || change.before?.rev !== rev : change.before != null) ||
      (remove ? change.after !== null : change.after?.id !== change.id || change.after.plan !== record.plan))
    throw Error('云端数据已变化，请刷新后重新查看')
  if (managed && !remove && Object.entries(record).some(([key, value]) =>
      value !== undefined && JSON.stringify(change.after[key]) !== JSON.stringify(value)))
    throw Error('实际变更与表单不一致，请重新核对')
  let result
  try {
    result = await call('execute_action', { previewId })
  } catch (error) {
    if (!managed || !current()) throw error
    const receipt = await call('get_receipt', { previewId }).catch(() => null)
    if (receipt?.status !== 'committed' || receipt.receipt !== previewId ||
        !receipt.changes?.some((row: any) => row.kind === kind && row.id === change.id))
      throw Error('提交结果待核对，请刷新后查看，勿重复保存。' + (error instanceof Error ? error.message : ''))
    result = receipt
  }
  if (result.receipt !== previewId) throw Error('无法确认云端结果，请刷新项目后核对')
  return { id: change.id }
}
