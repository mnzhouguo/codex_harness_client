export type BrainstormTodo = {
  title: string
  description?: string
}

export type BrainstormStatus = 'draft' | 'live' | 'ended' | 'committed'

export type BrainstormSession = {
  id: string
  title: string
  transcript: string
  minutesMd: string
  todos: BrainstormTodo[]
  updatedAt: string
  projectId?: string
  projectTitle?: string
  status?: BrainstormStatus
  createdAt?: string
  committedKbPath?: string | null
}
