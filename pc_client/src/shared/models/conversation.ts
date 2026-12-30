import type { TimelineItem } from './message'

export const approvalModes = {
  ask: { name: '请求批准', hint: '写入工作区外的文件或联网前询问你' },
  auto: { name: '帮我批准', hint: '由模型评估风险，自动批准或拒绝操作' },
  full: { name: '完全访问权限', hint: '可直接修改工作区外的文件并访问网络' },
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
