import { useState, type ReactNode } from 'react'
import { AppSideNav } from './AppSideNav'
import { StudioChrome } from './StudioChrome'

export function AppShell({ children }: { children: ReactNode }) {
  const [navVisible, setNavVisible] = useState(true)

  const [filter, setFilter] = useState('最近')
  return (
    <div className="shell">
      <StudioChrome setFilter={setFilter} filter={filter} onToggleSide={() => setNavVisible((v) => !v)} />
      <div className="shell-body">
        {navVisible && <AppSideNav filter={filter} />}
        <div className="shell-main">{children}</div>
      </div>
    </div>
  )
}
