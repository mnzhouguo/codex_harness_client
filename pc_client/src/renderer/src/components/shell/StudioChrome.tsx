import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { GlobalSearch } from './GlobalSearch'
import { Minus, Square, X, Search, Funnel, Check } from 'lucide-react'
import { useAppStore } from '../../stores/app_store'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

export function StudioChrome({
  onToggleSide,
  filter,
  setFilter,
}: {
  onToggleSide: () => void
  filter: string
  setFilter: (v: string) => void
}) {
  const [search, setSearch] = useState(false)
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

  const navigate = useNavigate()
  const inChat = useLocation().pathname === '/'
  const newChat = useCallback(async () => {
    const snapshot = await window.api.createConversation()
    useAppStore.getState().hydrate(snapshot as never)

    useAppStore.getState().setLibraryMode(false)
    navigate('/')
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus())
  }, [navigate])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'n' && !document.querySelector('.dialog-mask')) {
        e.preventDefault()
        void newChat()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [newChat])
  const menus: Record<string, Array<{ label: string; run: () => void }>> = {
    文件: [
      { label: '新建对话', run: newChat },
      { label: '设置', run: () => setSettingsOpen(true, 'models') },
    ],
    ...(inChat
      ? {
          编辑: [
            {
              label: '输入对话内容',
              run: () => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus(),
            },
          ],
        }
      : {}),
    视图: [
      { label: '显示或隐藏侧栏', run: onToggleSide },
      ...(inChat ? [{ label: '显示或隐藏交付区', run: () => setDeliveryVisible(!deliveryVisible) }] : []),
    ],
  }

  return (
    <header className="chrome">
      <div className="chrome-left">
        <button type="button" className="chrome-btn" onClick={onToggleSide} title="显示或隐藏侧栏">
          <WorkspaceIcon name="sidebarLeft" size={17} />
        </button>

        <button className="chrome-btn" title="搜索" onClick={() => setSearch(true)}>
          <Search size={16} />
        </button>
        <div className="menu-wrap" onMouseDown={(e) => e.stopPropagation()}>
          <button
            className="chrome-btn"
            title="筛选对话"
            onClick={() => setMenu(menu === 'filter' ? null : 'filter')}
          >
            <Funnel size={15} />
          </button>
          {menu === 'filter' && (
            <div className="menu-pop">
              {['最近', '执行中', '已置顶', '已归档'].map((key) => (
                <button
                  key={key}
                  onClick={() => {
                    setFilter(key)
                    setMenu(null)
                  }}
                >
                  {key}
                  {filter === key && <Check size={14} />}
                </button>
              ))}
            </div>
          )}
        </div>
        {search && <GlobalSearch close={() => setSearch(false)} />}
        <i className="menu-divider" />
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
                      setMenu(null)
                      item.run()
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <WindowControls />
    </header>
  )
}

export function WindowControls() {
  if (window.api?.browser) return null
  return (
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
  )
}
