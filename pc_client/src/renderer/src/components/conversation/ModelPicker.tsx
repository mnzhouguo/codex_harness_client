import { Orbit } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../../stores/app_store'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

export function InstalledModelPicker({ chatId, override, expanded }: { chatId: string; override?: string; expanded: boolean }) {
  const threadModel = useAppStore(s => s.installedThreadModel)
  const [defaultModel, setDefaultModel] = useState('')
  useEffect(() => {
    if (threadModel || override) return
    let cancelled = false
    let pending = false
    const refresh = async () => {
      if (pending) return
      pending = true
      try {
        const name = await window.api.getCodexDefaultModel(chatId)
        if (!cancelled) setDefaultModel(name)
      } catch {
        if (!cancelled) setDefaultModel('')
      } finally {
        pending = false
      }
    }
    const timer = window.setTimeout(refresh, 0)
    window.addEventListener('focus', refresh)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [chatId, threadModel, override])
  const model = threadModel || override || defaultModel
  const source = threadModel ? '当前对话模型' : override ? '已选模型' : '默认模型'
  const title = model ? `本机 Codex · ${source} ${model}，点击切换当前对话的模型` : '选择本机 Codex 模型'
  return <ModelPicker value={model || '本机 Codex'} expanded={expanded} installed={{ override, title }} />
}

export function ModelPicker({
  providerId,
  options,
  iconOnly = false,
  expanded = false,
  value,
  onPick,
  installed,
}: {
  providerId?: string
  options?: string[]
  iconOnly?: boolean
  expanded?: boolean
  value?: string
  onPick?: (id: string) => void
  installed?: { override?: string; title: string }
}) {
  const chatId = useAppStore((s) => s.activeId)
  const running = useAppStore((s) => s.turnRunning)
  const selected = useAppStore((s) => s.selectedModel)
  const catalog = useAppStore((s) => s.modelCatalog)
  const providers = useAppStore((s) => s.llmProviders)
  const activeId = useAppStore((s) => s.activeProviderId)
  const targetId = providerId ?? activeId
  const fallback = providers.find((p) => p.id === targetId)?.defaultModel ?? (targetId === activeId ? selected : '')
  const available = options ?? (targetId === activeId ? catalog : providers.find(p => p.id === targetId)?.models)
  const [localModels, setLocalModels] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const models = installed ? localModels : available?.length ? available : [value || fallback].filter(Boolean)
  const [open, setOpen] = useState(false)
  // 开发时界面会先热更新，仍在处理任务的旧窗口要等重启后才有新的预加载接口。
  const needsRestart = installed && typeof window.api.getCodexModels !== 'function'
  const disabled = needsRestart || (!onPick && running)
  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])
  useEffect(() => {
    if (!open || !installed || !chatId) return
    let cancelled = false
    setLocalModels([])
    setStatus('正在读取模型…')
    void window.api.getCodexModels(chatId).then(list => {
      if (cancelled) return
      setLocalModels(list)
      setStatus(list.length ? '' : '本机 Codex 未返回可选模型')
    }).catch(() => {
      if (!cancelled) setStatus('读取失败，请重新打开菜单')
    })
    return () => { cancelled = true }
  }, [open, !!installed, chatId])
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
  const selectedId = installed ? installed.override ?? '' : label
  const choose = (id: string) => {
    setOpen(false)
    if (onPick) onPick(id)
    else if (chatId && !disabled)
      void window.api.selectModel(chatId, id, !!installed)
        .then(s => useAppStore.getState().hydrate(s))
        .catch(error => useAppStore.getState().editDraft(chatId, { error: String(error) }))
  }
  return (
    <div ref={menu} className={`model-picker ${expanded ? 'expanded' : ''}`}>
      <button
        type="button"
        disabled={disabled}
        className="model-btn"
        aria-expanded={open}
        aria-label={installed ? '本机 Codex 模型' : undefined}
        title={needsRestart ? '任务结束后重启客户端即可切换模型' : installed?.title ?? (iconOnly ? '获取可用模型' : '选择具体模型')}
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
          {(installed ? ['', ...models] : models).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === selectedId}
              onClick={() => choose(id)}
            >
              <span>{id || '跟随本机默认'}</span>
              {id === selectedId ? <WorkspaceIcon name="check" size={15} /> : null}
            </button>
          ))}
          {!models.length && <small>{installed ? status : '请先探测模型'}</small>}
        </div>
      )}
    </div>
  )
}
