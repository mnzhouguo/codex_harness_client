import type { Conversation } from '../../shared/models/conversation'
import type { ProjectService } from '../project/project_service'
import { createTimelineItem } from '../../shared/models/message'
import { createHash, randomUUID } from 'node:crypto'
import type { WorkSnapshot } from '../../shared/models/project'
import { chatConnectors, type ChatConnector } from '../../shared/models/connectors'

type Tool = { name: string; description?: string; inputSchema: Record<string, unknown>; needsApproval: boolean }

export const projectToolNamespace = 'harmony_project'

export async function operation(service: ProjectService, chat: Conversation, connector: ChatConnector,
  tool: string, input: Record<string, unknown>, confirmed = false, previewId?: string) {
  const { result } = await service.connectorRequest(chat, connector, tool, input, confirmed, previewId)
  if (connector.projectContext && tool === 'preview_action') {
    if (typeof result.previewId !== 'string' || !result.previewId || result.committed !== false || !Array.isArray(result.changes)) throw Error('无有效预览回执')
    const text = '本体预览 ' + result.previewId + '（尚未执行）\n' + JSON.stringify(result.changes, null, 2)
    chat.messages.push(
      createTimelineItem({
        id: randomUUID(),
        kind: 'status',
        text,
        detail: JSON.stringify({ connector: connector.id, revision: connector.revision, project: chat.environment.project?.projectId, input, version: result.version, expires: result.expires, presentation: result.presentation }),
      }),
    )
  }
  return result
}

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export async function prepareConnectors(service: ProjectService, chat: Conversation, work: WorkSnapshot) {
  const active = chatConnectors(work, chat).filter(c => c.enabled)
  if (!active.length) return
  const bindings = new Map<string, { connector: ChatConnector; tool: Tool }>()
  const tools = []
  const names: string[] = []
  for (const connector of active) {
    try {
      const result = await service.connectorRequest(chat, connector)
      const list = result.tools as Tool[]
      if (!Array.isArray(list) || !list.length) throw Error('没有已启用的工具')
      for (const tool of list) {
        if (connector.projectContext && ['execute_action', 'verify_action'].includes(tool.name)) continue
        const name = 'mcp_' + digest([connector.id, tool.name]).slice(0, 10) + '_' + tool.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 49)
        bindings.set(name, { connector, tool })
        tools.push({ name, description: connector.name + ' · ' + (tool.description || tool.name), inputSchema: tool.inputSchema })
      }
      names.push(connector.name)
    } catch (error) {
      chat.messages.push(createTimelineItem({ id: randomUUID(), kind: 'status',
        text: connector.name + ' 连接失败 · ' + (error instanceof Error ? error.message : '请刷新项目') }))
    }
  }
  return {
    // thread/resume cannot replace registered tools. Rebind flat or differently scoped sessions.
    tools, names, key: digest([projectToolNamespace, chat.id, chat.ownerId, chat.origin, chat.workspaceId,
      chat.environment.project?.projectId, chat.environment.project?.taskId, chat.environment.expertEmployeeId,
      active.map(c => [c.id, c.revision]), tools]),
    async call(name: string, args: unknown, askTool: (title: string, detail: string) => Promise<boolean>) {
      const binding = bindings.get(name)
      if (!binding || !args || typeof args !== 'object' || Array.isArray(args)) throw Error('连接器或参数无效')
      const { connector, tool } = binding
      const label = connector.name + ' · ' + tool.name
      if (tool.needsApproval && !await askTool('允许调用 ' + label + '？', JSON.stringify(args, null, 2)))
        throw Error('已拒绝调用连接器')
      const result = await operation(service, chat, connector, tool.name, args as Record<string, unknown>, tool.needsApproval)
      chat.messages.push(createTimelineItem({ id: randomUUID(), kind: 'status', text: '已调用连接器 · ' + label }))
      return result
    },
  }
}
