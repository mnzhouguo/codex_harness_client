import { useState } from 'react'
import { useAppStore } from '../../stores/app_store'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

export function ModelPicker({
  iconOnly = false,
  expanded = false,
  value,
  onPick,
}: {
  iconOnly?: boolean
  expanded?: boolean
  value?: string
  onPick?: (id: string) => void
}) {
  const selected = useAppStore((s) => s.selectedModel)
  const catalog = useAppStore((s) => s.modelCatalog)
  const providers = useAppStore((s) => s.llmProviders)
  const activeId = useAppStore((s) => s.activeProviderId)
  const fallback = providers.find((p) => p.id === activeId)?.defaultModel ?? selected
  const models = catalog.length > 0 ? catalog : [fallback].filter(Boolean)
  const [open, setOpen] = useState(false)
  const label = value || selected || fallback || '选择模型'
  return (
    <div className={`model-picker ${expanded ? 'expanded' : ''}`}>
      <button
        type="button"
        className="model-btn"
        title={iconOnly ? '获取可用模型' : '选择具体模型'}
        onClick={() => setOpen((v) => !v)}
      >
        {!iconOnly && <span>{label}</span>}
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
                else void window.api.selectModel(id).then((s) => useAppStore.getState().hydrate(s as never))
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
