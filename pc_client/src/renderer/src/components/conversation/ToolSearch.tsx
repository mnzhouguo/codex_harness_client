import { Search, X } from 'lucide-react'
import { useRef, type KeyboardEvent } from 'react'

export function moveToolFocus(event: KeyboardEvent, container: HTMLElement, main = false) {
  if (event.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
  event.preventDefault()
  const rows = Array.from(container.querySelectorAll<HTMLElement>(main
    ? ':scope > button:enabled' : 'input,button:enabled:not(.tool-search button),a'))
  const i = rows.indexOf(event.target as HTMLElement)
  rows[(i + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus()
}

export function ToolSearch({ label, query, setQuery, onEnter, autoFocus }: {
  label: string
  query: string
  setQuery: (value: string) => void
  onEnter?: () => void
  autoFocus?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  return <label className="tool-search">
    <Search size={16} />
    <input ref={input} autoFocus={autoFocus} aria-label={label} placeholder={label} value={query}
      onChange={e => setQuery(e.target.value)} onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape' && query) {
          e.preventDefault()
          e.stopPropagation()
          setQuery('')
        }
        if (e.key === 'Enter' && onEnter) {
          e.preventDefault()
          onEnter()
        }
      }} />
    {query && <button type="button" aria-label="清空搜索" onClick={() => {
      setQuery('')
      input.current?.focus()
    }}><X size={14} /></button>}
  </label>
}
