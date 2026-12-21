import { useEffect, useState, type ReactNode } from 'react'
import { AppSideNav } from './AppSideNav'
import { StudioChrome } from './StudioChrome'

export function AppShell({ children }: { children: ReactNode }) {
  const [navVisible, setNavVisible] = useState(true)
  const [narrow, setNarrow] = useState(false)
  const [compact, setCompact] = useState(false)
  const [drawer, setDrawer] = useState(false)

  useEffect(() => {
    const sync = () => {
      setNarrow(window.innerWidth < 640)
      setCompact(window.innerWidth < 540)
      if (window.innerWidth >= 640) setDrawer(false)
    }
    sync()
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [])

  const toggleSide = () => {
    if (narrow) setDrawer((v) => !v)
    else setNavVisible((v) => !v)
  }

  return (
    <div className="shell">
      <StudioChrome onToggleSide={toggleSide} compact={compact} />
      <div className="shell-body">
        {!narrow && navVisible && <AppSideNav />}
        {narrow && drawer && (
          <div className="drawer-mask" onClick={() => setDrawer(false)}>
            <div className="drawer" onClick={(e) => e.stopPropagation()}>
              <AppSideNav />
            </div>
          </div>
        )}
        <div className="shell-main">{children}</div>
      </div>
    </div>
  )
}
