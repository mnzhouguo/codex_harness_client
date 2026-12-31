import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from 'react-resizable-panels'
import { isWordFile } from '@shared/filePreviewKind'
import { preloadWordPreview } from '../components/preview/DocumentPreview'
import { ChatSidePane } from '../components/conversation/ChatSidePane'
import { useAppStore } from '../stores/app_store'

const loadDelivery = () =>
  import('../components/delivery/FileDeliveryPane').then((m) => ({ default: m.FileDeliveryPane }))
const Delivery = lazy(loadDelivery)

function FileDeliveryPane() {
  return (
    <Suspense fallback={<div className="preview-status">正在加载文件栏…</div>}>
      <Delivery />
    </Suspense>
  )
}

export function WorkspacePage({ openDelivery = false }: { openDelivery?: boolean }) {
  const deliveryVisible = useAppStore((s) => s.deliveryVisible)
  const setDeliveryVisible = useAppStore((s) => s.setDeliveryVisible)
  const documentWidth = useAppStore((s) => s.documentWidth)
  const activeId = useAppStore((s) => s.activeId)
  const hasWord = useAppStore((s) => s.deliveredFiles.some((file) => isWordFile(file.path)))
  useEffect(() => {
    if (!hasWord || !window.requestIdleCallback) return
    const handle = requestIdleCallback(() => {
      // 只预热组件。工作区文档始终在用户点击后按权限读取。
      void loadDelivery().catch(() => {})
      preloadWordPreview()
    })
    return () => cancelIdleCallback(handle)
  }, [hasWord])
  const host = useRef<HTMLDivElement>(null)
  const documentPanel = useRef<ImperativePanelHandle>(null)
  const [width, setWidth] = useState(0)
  const minChat = 426
  const minDocument = 340
  const available = Math.max(1, width - 1)
  const split = deliveryVisible && available >= minChat + minDocument
  const docWidth = Math.min(available - minChat, Math.max(minDocument, documentWidth ?? available / 2))
  const docPct = split ? (100 * docWidth) / available : 50

  useEffect(() => {
    setDeliveryVisible(openDelivery)
  }, [activeId, openDelivery, setDeliveryVisible])

  useLayoutEffect(() => {
    const el = host.current!
    const sync = () => setWidth(el.clientWidth)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (split) documentPanel.current?.resize(docPct)
  }, [split, docPct])

  useEffect(() => {
    if (!deliveryVisible) return
    const close = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !document.querySelector('.dialog-mask,.file-menu,.chat-pop,.model-menu,.tool-menu:popover-open,.prompt-panel')
      )
        setDeliveryVisible(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [deliveryVisible])

  const delivery = <FileDeliveryPane key={activeId} />
  return (
    <div ref={host} className="workspace-main">
      <PanelGroup direction="horizontal">
        <Panel id="chat" order={1} minSize={split ? (minChat * 100) / available : 0}>
          <ChatSidePane />
        </Panel>
        {split && (
          <>
            <PanelResizeHandle
              className="resize-handle"
              onDragging={(dragging) => {
                if (dragging || !documentPanel.current) return
                const px = Math.round((documentPanel.current.getSize() * available) / 100)
                void window.api
                  .saveSettings({ documentWidth: px })
                  .then((s) => useAppStore.getState().hydrate(s))
              }}
            />
            <Panel
              id="delivery"
              order={2}
              ref={documentPanel}
              defaultSize={docPct}
              minSize={(minDocument * 100) / available}
            >
              {delivery}
            </Panel>
          </>
        )}
      </PanelGroup>
      {deliveryVisible && !split && (
        <>
          <div className="delivery-drawer-mask" onClick={() => setDeliveryVisible(false)} />
          <div className="delivery-drawer">{delivery}</div>
        </>
      )}
    </div>
  )
}
