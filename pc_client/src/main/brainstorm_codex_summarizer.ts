export function parseMinutesJson(text: string): { minutesMd: string; todos: Array<{ title: string }> } {
  return JSON.parse(text) as { minutesMd: string; todos: Array<{ title: string }> }
}
