export type TurnQuestion = {
  id: string
  header: string
  question: string
  options: string[]
}

export type TurnPrompt = {
  kind: 'command' | 'file' | 'permissions' | 'questions'
  title: string
  detail: string
  questions: TurnQuestion[]
  permissions: Record<string, unknown>
}
