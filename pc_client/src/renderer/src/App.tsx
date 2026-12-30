import type { AppSnapshot } from '@shared/app_snapshot'
import { TaskAlertSync } from './components/work/ProjectAlert'
import { RoomSync } from './components/work/room'
import { DialogHost } from './components/AppDialog'
import { useEffect, useState } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/shell/AppShell'
import { LoginPage } from './pages/LoginPage'
import { SettingsDialog } from './components/settings/SettingsDialog'
import { ConversationRoute } from './routes/ConversationRoute'
import { ProjectsRoute } from './routes/ProjectsRoute'
import { ProjectWorkspaceRoute } from './routes/ProjectWorkspaceRoute'
import { LibraryPage } from './components/library/LibraryPage'
import { TasksRoute } from './routes/TasksRoute'
import { BrainstormListRoute } from './routes/BrainstormListRoute'
import { BrainstormSessionRoute } from './routes/BrainstormSessionRoute'
import { useAppStore } from './stores/app_store'

import {ask as askOntology} from './components/AppDialog'
let shownJob=''
export default function App() {
  const [ready, setReady] = useState(false)
  const signedIn = useAppStore((s) => !!s.work.account)
  const hydrate = useAppStore((s) => s.hydrate)
  useEffect(() => {
    if (!window.api) throw new Error('工作台接口未就绪')
    let pending = true
    const sync = (state: AppSnapshot) => {
      if (pending) setReady(true)
      pending = false
      hydrate(state)
      const job=state.ontologyJob
      if(job&&shownJob!==job.id){
        shownJob=job.id
        void askOntology({title:'本体建模与业务分析',message:job.message}).then(yes=>window.api.approveOntology(job.id,yes))
      }
    }
    const unsubscribe = window.api.onState(sync)
    void window.api.getState().then(
      (state) => {
        if (pending) sync(state)
      },
      () => {
        if (pending) setReady(true)
      },
    )
    return () => {
      pending = false
      unsubscribe()
    }
  }, [hydrate])
  if (!ready) return null
  return signedIn ? <Workbench /> : <LoginPage />
}

function Workbench() {
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!document.querySelector('.dialog-mask') && e.ctrlKey && e.key === ',') {
        e.preventDefault()
        setSettingsOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setSettingsOpen])

  return (
    <HashRouter>
      <RoomSync />
      <TaskAlertSync />
      <div className="app-root">
        <AppShell>
          <Routes>
            <Route path="/" element={<ConversationRoute />} />
            <Route path="/projects" element={<ProjectsRoute />} />
            <Route path="/projects/:id" element={<ProjectWorkspaceRoute />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/tasks" element={<TasksRoute />} />
            <Route path="/brainstorm" element={<BrainstormListRoute />} />
            <Route path="/brainstorm/:id" element={<BrainstormSessionRoute />} />
          </Routes>
        </AppShell>
        <SettingsDialog />
        <DialogHost />
      </div>
    </HashRouter>
  )
}
