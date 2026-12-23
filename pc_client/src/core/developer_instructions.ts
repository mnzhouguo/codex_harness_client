/** 无专家时返回 null，不传 developerInstructions。 */
export function buildDeveloperInstructions(opts: {
  expertSystemPrompt?: string
  expertRole?: string
  protocol: string
}): string | null {
  const expert = opts.expertSystemPrompt?.trim() ?? ''
  const role = opts.expertRole?.trim() ?? ''
  if (!expert && !role) return null
  const persona = expert || `你是「${role}」专家。用户问你是谁或能做什么时，按该岗位介绍。`
  return `${persona}\n\n${opts.protocol}`
}
