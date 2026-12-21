import { useEffect, useRef, useState } from 'react'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { ChatSidePane } from '../components/conversation/ChatSidePane'
import { FileDeliveryPane } from '../components/delivery/FileDeliveryPane'
import { useAppStore } from '../stores/app_store'

function deliveryWidth(win: number, stored: number | null): number {
  const sidebar = win < 640 ? 0 : 264
  const handle = sidebar > 0 ? 6 : 0
  const fallback = Math.min(394, Math.max(292, win * 0.24))
  const maxDoc = Math.max(280, win - sidebar - 426 - handle)
  return Math.min(maxDoc, Math.max(280, stored ?? fallback))
}

function deliveryPct(win: number, stored: number | null): number {
  const sidebar = win < 640 ? 0 : 264
  return (deliveryWidth(win, stored) / Math.max(1, win - sidebar)) * 100
}

export function WorkspacePage() {
  const deliveryVisible = useAppStore((s) => s.deliveryVisible)
  const setDeliveryVisible = useAppStore((s) => s.setDeliveryVisible)
  const documentWidth = useAppStore((s) => s.documentWidth)
  const activeId = useAppStore((s) => s.activeId)
  const [compact, setCompact] = useState(false)
  const [docPct, setDocPct] = useState(() =>
    deliveryPct(typeof window === 'undefined' ? 1280 : window.innerWidth, documentWidth),
  )
  const dragging = useRef(false)

  useEffect(() => {
    useAppStore.setState({ deliveryVisible: false })
  }, [activeId])

  useEffect(() => {
    const sync = () => {
      setCompact(window.innerWidth < 960)
      setDocPct(deliveryPct(window.innerWidth, documentWidth))
    }
    sync()
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [documentWidth])

  if (!deliveryVisible) return <ChatSidePane />
  if (compact) {
    return (
      <div className="workspace-main compact-workspace">
        <ChatSidePane />
        <div className="delivery-drawer-mask" onClick={() => setDeliveryVisible(false)} />
        <div className="delivery-drawer">
          <div className="delivery-wrap">
            <FileDeliveryPane />
          </div>
        </div>
      </div>
    )
  }
  return (
    <PanelGroup
      key={Math.round(docPct * 10)}
      direction="horizontal"
      className="workspace-main"
      onLayout={(sizes) => {
        if (!dragging.current) return
        const sidebar = window.innerWidth < 640 ? 0 : 264
        const px = Math.round(((sizes[1] ?? 0) / 100) * Math.max(1, window.innerWidth - sidebar))
        void window.api.saveSettings({ documentWidth: px }).then((s) => useAppStore.getState().hydrate(s as never))
      }}
    >
      <Panel defaultSize={100 - docPct} minSize={(426 / Math.max(1, window.innerWidth - 264)) * 100}>
        <ChatSidePane />
      </Panel>
      <PanelResizeHandle className="resize-handle" onDragging={(value) => { dragging.current = value }} />
      <Panel defaultSize={docPct} minSize={22} maxSize={72}>
        <div className="delivery-wrap">
          <FileDeliveryPane />
        </div>
      </Panel>
    </PanelGroup>
  )
}
