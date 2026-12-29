import type { Conversation } from '../../shared/models/conversation'
import type { ProjectService } from '../project/project_service'
import { createTimelineItem } from '../../shared/models/message'
import { randomUUID } from 'node:crypto'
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
    '当前项目动态本体。先调用 list_actions（inputJson 为 {}）发现动作契约和流程，再用 query_objects 核对事实。按需 search_ontology、describe_type、traverse_links、execute_function 或 get_events。参数取自当前服务返回的定义，inputJson 必须是 JSON 对象字符串。变更只能调用 preview_action，检查差异、影响和风险，保留完整 previewId，等待用户在预览卡确认。不可执行或提交。',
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
export async function operation(
  service: ProjectService,
  chat: Conversation,
  tool: string,
  input: Record<string, unknown>,
  approval?: string,
) {
  if (
    service.work.me !== chat.ownerId ||
    (!operations.includes(tool) &&
      !(['verify_action', 'execute_action'].includes(tool) && approval && approval === input.previewId))
  )
    throw Error('不允许此操作')
  const result = await service.ontologyRequest(chat, tool, input, approval)
  if (tool === 'preview_action') {
    if (typeof result.previewId !== 'string' || !result.previewId || result.committed !== false || !Array.isArray(result.changes)) throw Error('无有效预览回执')
    const text = '本体预览 ' + result.previewId + '（尚未执行）\n' + JSON.stringify(result.changes, null, 2)
    chat.messages.push(
      createTimelineItem({
        id: randomUUID(),
        kind: 'status',
        text,
        detail: JSON.stringify({ project: chat.environment.project?.projectId, input, expires: result.expires, presentation: result.presentation }),
      }),
    )
  }
  return result
}
export async function dynamicOntology(service: ProjectService, chat: Conversation, args: unknown) {
  if (!args || typeof args !== 'object') throw Error('参数错误')
  const { tool, inputJson } = args as { tool: string; inputJson: string }
  if (!operations.includes(tool)) throw Error('只允许查询和预览，写入需用户明确确认')
  const input = JSON.parse(inputJson || '{}')
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('工具参数必须为对象')
  return operation(service, chat, tool, input)
}
