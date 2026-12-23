import type { BrainstormTodo } from '../../shared/models/brainstorm_session'

export function parseMinutesJson(text: string, transcript = '') {
  const invalid = new Error('纪要格式不完整，请重新整理')
  let data
  try {
    data = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
  } catch {
    throw invalid
  }
  if (
    typeof data?.minutesMd !== 'string' ||
    !data.minutesMd.trim() ||
    !Array.isArray(data.todos) ||
    data.todos.length > 20
  )
    throw invalid
  const field = (v: unknown) => (typeof v === 'string' ? v.trim() || undefined : undefined)
  const todos: BrainstormTodo[] = data.todos.map((item: BrainstormTodo) => {
    const title = field(item?.title)
    if (!title) throw invalid
    const source = field(item.source)
    return {
      title,
      description: field(item.description),
      owner: field(item.owner),
      due: field(item.due),
      source: source && transcript.includes(source) ? source : undefined,
    }
  })
  return { minutesMd: data.minutesMd.trim(), todos }
}
