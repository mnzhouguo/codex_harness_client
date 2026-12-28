import type { Conversation } from '../../shared/models/conversation'
import type { ProjectService } from '../project/project_service'
import { callOntology } from './ontology_mcp'
import { createTimelineItem } from '../../shared/models/message'
import { randomUUID } from 'node:crypto'
export const pilot = '7df3fcb4-fe94-4f25-8876-53eb49108679'
const operations = [
  'search_ontology',
  'describe_type',
  'query_objects',
  'traverse_links',
  'list_actions',
  'execute_function',
  'preview_action',
  'get_events',
]
export const ontologyTool = {
  name: 'enterprise_ontology',
  description:
    '当前项目本体。按需查询或预览操作，不能提交。先用 list_actions 和 query_objects，知识库查询 inputJson={"type":"KnowledgeBase"}，函数用 {"name":"match","text":"任务能力"} 或 {"name":"schedule","deadline":"YYYY-MM-DD"}，无基线不要指定 deadline。preview_action 的 inputJson 用 {"action":"ApplyProjectPlan","plans":[{"title":"标题","requirements":[{"asset":"资料id","version":5,"paragraph":1}]}],"tasks":[{"title":"任务","plan":"计划名或ID","criteria":"验收","days":1,"dependencies":[],"experts":[]}]}。更新必须传 id，传入实际成员姓名或ID作为 assignee，数组可空。返回的 candidates 仅允许建议，未授权不能指派；确需首次授权时 ApplyProjectPlan 可包含 grantExpert 单个 ID，仅限当前用户。查询结果是事实，预览只展示建议，返回完整 previewId，请用户在预览卡片中核对并点击确认写入。',
  inputSchema: {
    type: 'object',
    properties: {
      tool: { type: 'string', enum: operations },
      inputJson: { type: 'string', description: 'JSON object encoded as string, use {} if no arguments' },
    },
    required: ['tool', 'inputJson'],
    additionalProperties: false,
  },
}
export function eligible(chat: Conversation) {
  const p = chat.environment.project
  return (
    p?.projectId === pilot &&
    !p.taskId &&
    chat.origin.replace(/\/$/, '') === 'http://127.0.0.1:3780' &&
    chat.workspaceId === 1
  )
}
export async function operation(
  service: ProjectService,
  chat: Conversation,
  tool: string,
  input: Record<string, unknown>,
  approval?: string,
) {
  if (
    !eligible(chat) ||
    service.work.me !== chat.ownerId ||
    (!operations.includes(tool) &&
      !(['verify_action', 'execute_action'].includes(tool) && approval && approval === input.previewId))
  )
    throw Error('不允许此操作')
  const ticket = await service.ontologyTicket(pilot, chat.id, tool, approval)
  const result = await callOntology(tool, { project: pilot, thread: chat.id, input, ticket })
  if (tool === 'preview_action') {
    const text = '本体预览 ' + result.previewId + '（尚未执行）\n' + JSON.stringify(result.changes, null, 2)
    chat.messages.push(
      createTimelineItem({
        id: randomUUID(),
        kind: 'status',
        text,
        detail: JSON.stringify({ input, expires: result.expires, after: result.after }),
      }),
    )
  }
  return result
}
export async function dynamicOntology(service: ProjectService, chat: Conversation, args: unknown) {
  if (!args || typeof args !== 'object') throw Error('参数错误')
  const { tool, inputJson } = args as { tool: string; inputJson: string }
  if (!operations.includes(tool)) throw Error('只允许查询和预览，写入需用户明确确认')
  return operation(service, chat, tool, JSON.parse(inputJson || '{}'))
}
