import type { ChatEngine } from './chat_engine'
import type { TimelineItem } from './message'

export type Conversation = {
  id: string
  title: string
  updatedAt: string
  messages: TimelineItem[]
  threadId: string | null
  engine: ChatEngine
  expertEmployeeId?: string
  expertRole?: string
  expertNickname?: string
  expertPackageVersion?: number
  expertSkillRoots: string[]
  expertSystemPrompt?: string
  chipAdaptPhase?: string
  cwd?: string
}
