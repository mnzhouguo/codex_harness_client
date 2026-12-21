import { useEffect, useState } from 'react'
import { Minus, Square, X } from 'lucide-react'
import { useAppStore } from '../../stores/app_store'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

export function StudioChrome({ onToggleSide, compact = false }: { onToggleSide: () => void; compact?: boolean }) {
  const [menu, setMenu] = useState<string | null>(null)
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const deliveryVisible = useAppStore((s) => s.deliveryVisible)
  const setDeliveryVisible = useAppStore((s) => s.setDeliveryVisible)

  const menus: Record<string, Array<{ label: string; run: () => void }>> = {
    文件: [
      {
        label: '新建对话',
        run: () => {
          void window.api.createConversation().then((s) => useAppStore.getState().hydrate(s as never))
        },
      },
      { label: '保存文档', run: () => undefined },
      { label: '设置', run: () => setSettingsOpen(true, 'models') },
    ],
    编辑: [{ label: '输入对话内容', run: () => document.querySelector('textarea')?.focus() }],
    视图: [
      { label: '显示或隐藏侧栏', run: onToggleSide },
      { label: '显示或隐藏交付区', run: () => setDeliveryVisible(!deliveryVisible) },
    ],
    帮助: [
      {
        label: 'Alt + N　新建对话',
        run: () => {
          void window.api.createConversation().then((s) => useAppStore.getState().hydrate(s as never))
        },
      },
      { label: 'Shift + Enter　换行', run: () => document.querySelector('textarea')?.focus() },
    ],
  }

  return (
    <header className="chrome">
      <div className="chrome-left">
        <button type="button" className="chrome-btn" onClick={onToggleSide} title="显示或隐藏侧栏">
          <WorkspaceIcon name="sidebarLeft" size={17} />
        </button>
        {!compact && (
          <>
        <button type="button" className="chrome-btn" title="后退" disabled>
          <WorkspaceIcon name="chevronLeft" size={16} />
        </button>
        <button type="button" className="chrome-btn" title="前进" disabled>
          <WorkspaceIcon name="chevronRight" size={16} />
        </button>
        {Object.keys(menus).map((name) => (
          <div key={name} className="menu-wrap" onMouseDown={(e) => e.stopPropagation()}>
            <button type="button" className="menu-btn" onClick={() => setMenu(menu === name ? null : name)}>
              {name}
            </button>
            {menu === name && (
              <div className="menu-pop">
                {menus[name].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      item.run()
                      setMenu(null)
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
          </>
        )}
      </div>
      <div className="chrome-win">
        <button type="button" onClick={() => window.api?.minimize()} aria-label="最小化">
          <Minus size={14} />
        </button>
        <button type="button" onClick={() => window.api?.maximize()} aria-label="最大化">
          <Square size={12} />
        </button>
        <button type="button" className="win-close" onClick={() => window.api?.close()} aria-label="关闭">
          <X size={14} />
        </button>
      </div>
    </header>
  )
}
