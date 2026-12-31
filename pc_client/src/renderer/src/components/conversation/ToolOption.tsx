import { Check } from 'lucide-react'
import type { ReactNode } from 'react'

export function ToolOption({ id, name, description, icon, selected, onClick }: {
  id: string
  name: string
  description: string
  icon?: ReactNode
  selected?: boolean
  onClick: () => void
}) {
  const hue = Array.from(id).reduce((value, char) => (value * 31 + char.charCodeAt(0)) % 360, 0)
  return <button type="button" className="tool-option" aria-label={name} aria-pressed={selected}
    title={name + '\n' + description} onClick={onClick}>
    <span className="tool-icon" aria-hidden="true"
      style={{ background: `hsl(${hue} 80% 93%)`, color: `hsl(${hue} 70% 31%)` }}>
      {icon ?? Array.from(name)[0]?.toUpperCase()}
    </span>
    <span className="tool-copy"><span>{name}</span><small>{description}</small></span>
    {selected && <Check size={15} />}
  </button>
}
