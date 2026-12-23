import { Orbit } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../../stores/app_store'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

export function ModelPicker({
  providerId,
  iconOnly = false,
  expanded = false,
  value,
  onPick,
}: {
  providerId?: string
  iconOnly?: boolean
  expanded?: boolean
  value?: string
  onPick?: (id: string) => void
}) {
  const chatId = useAppStore((s) => s.activeId)
  const running = useAppStore((s) => s.turnRunning)
  const selected = useAppStore((s) => s.selectedModel)
  const catalog = useAppStore((s) => s.modelCatalog)
  const providers = useAppStore((s) => s.llmProviders)
  const activeId = useAppStore((s) => s.activeProviderId)
  const targetId = providerId ?? activeId
  const fallback = providers.find((p) => p.id === targetId)?.defaultModel ?? (targetId === activeId ? selected : '')
  const models = targetId === activeId && catalog.length ? catalog : [fallback].filter(Boolean)
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (iconOnly) event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('mousedown', outside)
    window.addEventListener('keydown', key, iconOnly)
    return () => {
      window.removeEventListener('mousedown', outside)
      window.removeEventListener('keydown', key, iconOnly)
    }
  }, [open, iconOnly])
  const label = value || (targetId === activeId && selected) || fallback || '选择模型'
  return (
    <div ref={menu} className={`model-picker ${expanded ? 'expanded' : ''}`}>
      <button
        type="button"
        disabled={!onPick && running}
        className="model-btn"
        aria-expanded={open}
        title={iconOnly ? '获取可用模型' : '选择具体模型'}
        onClick={() => setOpen((v) => !v)}
      >
        {!iconOnly && (
          <>
            <Orbit size={15} />
            <span>{label}</span>
          </>
        )}
        <WorkspaceIcon name="chevronDown" size={iconOnly ? 18 : 14} />
      </button>
      {open && (
        <div className="model-menu">
          {models.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setOpen(false)
                if (onPick) onPick(id)
                else if (chatId)
                  void window.api
                    .selectModel(chatId, id)
                    .then((s) => useAppStore.getState().hydrate(s as never))
              }}
            >
              <span>{id}</span>
              {id === label ? <WorkspaceIcon name="check" size={15} /> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
