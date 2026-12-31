import { Hammer, X } from 'lucide-react'

const reference = /\/(?:本地技能|技能)「([^」\r\n]+)」/g

export function skillNames(text: string) {
  return text.replace(reference, '$1').replace(/\/(?:本地技能|技能)「([^」\r\n]*…)$/, '$1')
}

export function skillDraft(body: string) {
  const skillRefs = new Set<string>()
  const text = body.replace(reference, token => {
    skillRefs.add(token)
    return ''
  })
  return { text: skillRefs.size ? text.trimStart() : text, skillRefs: [...skillRefs] }
}

export function SkillTag({ token, onRemove }: { token: string; onRemove?: () => void }) {
  const name = token.slice(token.indexOf('「') + 1, -1)
  const label = token.slice(1)
  if (!onRemove) return <span className="skill-tag" title={label}><Hammer size={14} /><span>{name}</span></span>
  return <button type="button" className="skill-tag draft-skill" title={'移除' + label}
    aria-label={'移除' + label} onClick={onRemove}>
    <Hammer size={14} /><X size={14} /><span>{name}</span>
  </button>
}

export function SkillText({ text }: { text: string }) {
  const parts = []
  let start = 0
  for (const match of text.matchAll(reference)) {
    parts.push(text.slice(start, match.index), <SkillTag key={match.index} token={match[0]} />)
    start = match.index + match[0].length
  }
  return start ? <>{parts}{text.slice(start)}</> : text
}
