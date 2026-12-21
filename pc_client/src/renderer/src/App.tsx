import { useEffect } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/shell/AppShell'
import { SettingsDialog } from './components/settings/SettingsDialog'
import { ConversationRoute } from './routes/ConversationRoute'
import { ProjectsRoute } from './routes/ProjectsRoute'
import { ProjectWorkspaceRoute } from './routes/ProjectWorkspaceRoute'
import { TasksRoute } from './routes/TasksRoute'
import { BrainstormListRoute } from './routes/BrainstormListRoute'
import { BrainstormSessionRoute } from './routes/BrainstormSessionRoute'
import { useAppStore } from './stores/app_store'

export default function App() {
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  useEffect(() => {
    if (!window.api) return
    void window.api.getState().then((s) => useAppStore.getState().hydrate(s as never))
    void window.api.workList?.().then((w) => useAppStore.setState({ work: w as never }))
    return window.api.onState((s) => useAppStore.getState().hydrate(s as never))
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'n') {
        void window.api.createConversation().then((s) => useAppStore.getState().hydrate(s as never))
      }
      if (e.ctrlKey && e.key === ',') {
        e.preventDefault()
        setSettingsOpen(true, 'models')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setSettingsOpen])

  return (
    <HashRouter>
      <div className="app-root">
        <AppShell>
          <Routes>
            <Route path="/" element={<ConversationRoute />} />
            <Route path="/projects" element={<ProjectsRoute />} />
            <Route path="/projects/:id" element={<ProjectWorkspaceRoute />} />
            <Route path="/tasks" element={<TasksRoute />} />
            <Route path="/brainstorm" element={<BrainstormListRoute />} />
            <Route path="/brainstorm/:id" element={<BrainstormSessionRoute />} />
          </Routes>
        </AppShell>
        <SettingsDialog />
      </div>
    </HashRouter>
  )
}
