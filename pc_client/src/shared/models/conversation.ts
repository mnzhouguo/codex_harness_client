import type { TimelineItem } from './message'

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
  pinned?: boolean
  archived?: boolean
  updatedAt: string
  messages: TimelineItem[]
  ontologyThread?: boolean
  ontologyOptOut?: boolean
  threadId: string | null
  engine: 'codex'
  openFilePath?: string
}

export type RunTarget = { conversationId: string; runId: string }
