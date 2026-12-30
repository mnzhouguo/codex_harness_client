import type { TimelineItem } from './message'

export const approvalModes = {
  ask: { name: '请求批准', hint: '编辑外部文件和使用互联网时始终询问' },
  auto: { name: '帮我批准', hint: '仅对检测到的风险操作请求批准' },
  full: { name: '完全访问权限', hint: '可不受限制地访问互联网和你电脑上的任何文件' },
}
export type ApprovalMode = keyof typeof approvalModes
export type CodexKernel = 'custom' | 'installed'
export function isApprovalMode(mode: unknown): mode is ApprovalMode {
  return typeof mode === 'string' && Object.hasOwn(approvalModes, mode)
}

export type ProjectContext = {
  projectId: string
  projectTitle: string
  taskId?: string
  taskTitle?: string
  expertIds: string[]
  skillIds: string[]
  connectorIds: string[]
}

export type ConversationEnvironment = {
  cwd: string
  providerId: string
  model: string
  knowledgeBaseLabel: string
  expertEmployeeId?: string
  localExpert?: string
  projectDirectory?: boolean
  expertRole?: string
  expertNickname?: string
  expertSkillRoots: string[]
  expertSystemPrompt?: string
  project?: ProjectContext
}

export type Conversation = {
  id: string
  ownerId: string
  workspaceId: number
  origin: string
  environment: ConversationEnvironment
  title: string
  approvalMode?: ApprovalMode
  pinned?: boolean
  archived?: boolean
  unreadRunId?: string
  updatedAt: string
  messages: TimelineItem[]
  connectorChoices?: Record<string, boolean>
  connectorKey?: string
  threadId: string | null
  engine: 'codex'
  codexKernel?: CodexKernel
  installedModelOverride?: string
  openFilePath?: string
}

export type RunTarget = { conversationId: string; runId: string }
