import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useMatch } from 'react-router-dom'
import { activeConversation, useAppStore } from '../../stores/app_store'
import { AppSideNav } from './AppSideNav'
import { StudioChrome } from './StudioChrome'

function observeFocus(update: () => void) {
  window.addEventListener('focus', update)
  window.addEventListener('blur', update)
  document.addEventListener('visibilitychange', update)
  return () => {
    window.removeEventListener('focus', update)
    window.removeEventListener('blur', update)
    document.removeEventListener('visibilitychange', update)
  }
}

export function AppShell({ children }: { children: ReactNode }) {
  const [navVisible, setNavVisible] = useState(true)
  const [filter, setFilter] = useState('最近')
  const focused = useSyncExternalStore(observeFocus, () => document.hasFocus() && !document.hidden)
  const inChat = useMatch('/')
  const viewedId = useAppStore(s => inChat && focused && !s.settingsOpen ? s.activeId : null)
  const readRunId = useAppStore(s => viewedId ? activeConversation(s)?.unreadRunId : undefined)

  useEffect(() => {
    if (!viewedId || !readRunId) return
    void window.api.saveSettings({ conversationId: viewedId, readRunId }).catch(error => {
      if (useAppStore.getState().activeId === viewedId) console.warn('未能保存对话已读状态', error)
    })
  }, [viewedId, readRunId])

  return (
    <div className="shell">
      <StudioChrome setFilter={setFilter} filter={filter} onToggleSide={() => setNavVisible((v) => !v)} />
      <div className="shell-body">
        {navVisible && <AppSideNav filter={filter} viewedId={viewedId} />}
        <div className="shell-main">{children}</div>
      </div>
    </div>
  )
}
