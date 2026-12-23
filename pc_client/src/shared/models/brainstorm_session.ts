export type BrainstormTodo = {
  title: string
  description?: string
  owner?: string
  due?: string
  source?: string
  selected?: boolean
}

export type BrainstormSession = {
  id: string
  scope?: string
  organizing?: boolean
  title: string
  transcript: string
  minutesMd: string
  todos: BrainstormTodo[]
  updatedAt: string
  projectId?: string
  projectTitle?: string
  status?: 'draft' | 'live' | 'ended' | 'committed'
  createdAt?: string
}

export type MeetingInput = {
  id?: string
  title: string
  projectId: string
  transcript: string
}
