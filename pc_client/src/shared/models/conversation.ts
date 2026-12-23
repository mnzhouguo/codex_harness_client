import type { ChatEngine } from './chat_engine'
import type { TimelineItem } from './message'

export type ProjectContext = {
  capabilityVersion?:number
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
  expertRole?: string
  expertNickname?: string
  expertPackageVersion?: number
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
  pinned?: boolean
  archived?: boolean
  updatedAt: string
  messages: TimelineItem[]
  threadId: string | null
  engine: ChatEngine
  chipAdaptPhase?: string
  openFilePath?: string
}

export type RunTarget = { conversationId: string; runId: string }
