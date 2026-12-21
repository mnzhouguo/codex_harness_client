import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Minimize2, Plus } from 'lucide-react'
import { useAppStore } from '../../stores/app_store'
import { FileTypeIcon } from './MarkdownFileIcon'
import { FilePreview, previewIsEditable } from './FilePreview'
import {
  CloseIcon,
  CloudUploadIcon,
  MaximizeIcon,
  MonitorIcon,
  MoreCircleIcon,
  PanelIcon,
  ShareArrowIcon,
} from './FileAreaIcons'
function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

function tabName(path: string): string {
  return basename(path).replace(/\.(md|markdown)$/i, '')
}

function samePath(a: string, b: string): boolean {
  return a.replaceAll('/', '\\').toLowerCase() === b.replaceAll('/', '\\').toLowerCase()
}

export function FileDeliveryPane() {
  const files = useAppStore((s) => s.deliveredFiles)
  const path = useAppStore((s) => s.openDocumentPath)
  const text = useAppStore((s) => s.openDocumentText)
  const error = useAppStore((s) => s.deliveryError)
  const activeId = useAppStore((s) => s.activeId)
  const running = useAppStore((s) => s.turnRunning)
  const cwd = useAppStore((s) => s.workDirectory)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const setDeliveryVisible = useAppStore((s) => s.setDeliveryVisible)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [triedPath, setTriedPath] = useState<string | null>(null)
  const [pickOpen, setPickOpen] = useState(false)
  const [pickPath, setPickPath] = useState('')
  const [tabs, setTabs] = useState<string[]>([])
  const [closed, setClosed] = useState<string[]>([])
  const [newMenu, setNewMenu] = useState(false)
  const [moreMenu, setMoreMenu] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [shared, setShared] = useState(false)
  const [hidden, setHidden] = useState(false)
  const editable = !!path && previewIsEditable(path)
  const shownTabs =
    path && !hidden && !closed.some((item) => samePath(item, path)) && !tabs.some((item) => samePath(item, path))
      ? [...tabs, path]
      : tabs
  const dirty = editing && draft !== text
  const wasRunning = useRef(false)
  const titleRefs = useRef(new Map<string, HTMLSpanElement>())
  const [faded, setFaded] = useState<Record<string, boolean>>({})

  useLayoutEffect(() => {
    const next: Record<string, boolean> = {}
    titleRefs.current.forEach((el, key) => {
      next[key] = el.scrollWidth > el.clientWidth + 1
    })
    setFaded((prev) => {
      const keys = Object.keys(next)
      if (keys.length === Object.keys(prev).length && keys.every((key) => prev[key] === next[key])) return prev
      return next
    })
  }, [shownTabs])

  useEffect(() => {
    setTriedPath(null)
    setTabs([])
    setClosed([])
  }, [activeId])

  useEffect(() => {
    if (wasRunning.current && !running && error) setTriedPath(null)
    wasRunning.current = running
  }, [running, error])

  useEffect(() => {
    if (path || files.length === 0 || triedPath === files[0].path) return
    if (closed.some((item) => samePath(item, files[0].path))) return
    setTriedPath(files[0].path)
    void window.api.openFile(files[0].path, files[0].line).then((s) => {
      useAppStore.getState().hydrate(s as never)
    })
  }, [path, files, triedPath, closed])

  useEffect(() => {
    if (!path || closed.some((item) => samePath(item, path))) return
    setHidden(false)
    setTabs((prev) => (prev.some((item) => samePath(item, path)) ? prev : [...prev, path]))
  }, [path])

  useEffect(() => {
    const reopen = (event: Event) => {
      const next = (event as CustomEvent<string>).detail
      if (!next) return
      setClosed((prev) => prev.filter((item) => !samePath(item, next)))
      setHidden(false)
      setTabs((prev) => (prev.some((item) => samePath(item, next)) ? prev : [...prev, next]))
    }
    window.addEventListener('file-area-open', reopen)
    return () => window.removeEventListener('file-area-open', reopen)
  }, [])

  useEffect(() => {
    setEditing(false)
    setDraft(text)
  }, [path, text])

  useEffect(() => {
    if (!newMenu && !moreMenu) return
    const close = () => {
      setNewMenu(false)
      setMoreMenu(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [newMenu, moreMenu])

  const open = (next: string, line?: number) => {
    setClosed((prev) => prev.filter((item) => !samePath(item, next)))
    setHidden(false)
    setTabs((prev) => (prev.some((item) => samePath(item, next)) ? prev : [...prev, next]))
    void window.api.openFile(next, line).then((s) => useAppStore.getState().hydrate(s as never))
  }

  const closeTab = (target: string) => {
    const nextTabs = shownTabs.filter((item) => !samePath(item, target))
    setTabs(nextTabs)
    setClosed((prev) => [...prev.filter((item) => !samePath(item, target)), target])
    if (path && samePath(path, target)) {
      const next = nextTabs[nextTabs.length - 1]
      if (next) open(next)
      else setHidden(true)
    }
  }

  const share = async () => {
    if (!path) return
    await navigator.clipboard.writeText(path)
    setShared(true)
    setTimeout(() => setShared(false), 1200)
  }

  return (
    <aside className={`delivery file-area${expanded ? ' expanded' : ''}`}>
      <div className="file-tabs">
        <div className="file-tabs-list">
          {shownTabs.map((tab) => {
            const active = !!path && samePath(path, tab)
            return (
              <div key={tab} className={`file-tab${active ? ' active' : ''}`} title={basename(tab)}>
                <button type="button" className="file-tab-main" onClick={() => open(tab)}>
                  <FileTypeIcon path={tab} size={16} />
                  <span
                    className={faded[tab] ? 'fade' : ''}
                    ref={(el) => {
                      if (el) titleRefs.current.set(tab, el)
                      else titleRefs.current.delete(tab)
                    }}
                  >
                    {tabName(tab)}
                  </span>
                </button>
                <button type="button" className="file-tab-close" title="关闭" onClick={() => closeTab(tab)}>
                  <CloseIcon />
                </button>
              </div>
            )
          })}
        </div>
        <div className="file-tab-new" onMouseDown={(e) => e.stopPropagation()}>
          <button type="button" title="打开文件" onClick={() => setNewMenu((v) => !v)}>
            <Plus size={16} />
          </button>
          {newMenu && (
            <div className="file-menu file-new-menu">
              <button
                type="button"
                onClick={() => {
                  setNewMenu(false)
                  setPickOpen(true)
                }}
              >
                打开工作区文件
              </button>
              {files.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => {
                    setNewMenu(false)
                    open(file.path, file.line)
                  }}
                >
                  <FileTypeIcon path={file.path} size={14} />
                  <span>{file.basename}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="file-tabs-actions">
          <button type="button" title={expanded ? '退出全屏' : '全屏'} onClick={() => setExpanded((v) => !v)}>
            {expanded ? <Minimize2 size={16} /> : <MaximizeIcon />}
          </button>
          <button type="button" title="收起文件区域" onClick={() => setDeliveryVisible(false)}>
            <PanelIcon />
          </button>
        </div>
      </div>

      {path && !hidden && (
        <div className="file-toolbar">
          <div className="file-toolbar-name">
            <span>{basename(path)}</span>
            {editable && (
              <button
                type="button"
                title={editing ? '预览' : '编辑'}
                onClick={() => {
                  setDraft(text)
                  setEditing((v) => !v)
                }}
              >
                <MonitorIcon />
              </button>
            )}
          </div>
          <div className="file-toolbar-actions">
            <button type="button" title="在资源管理器中显示" onClick={() => void window.api.revealFile(path)}>
              <CloudUploadIcon />
            </button>
            <div className="file-more" onMouseDown={(e) => e.stopPropagation()}>
              <button type="button" title="更多" onClick={() => setMoreMenu((v) => !v)}>
                <MoreCircleIcon />
              </button>
              {moreMenu && (
                <div className="file-menu file-more-menu">
                  {editable && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenu(false)
                        setDraft(text)
                        setEditing((v) => !v)
                      }}
                    >
                      {editing ? '预览' : '编辑'}
                    </button>
                  )}
                  {dirty && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenu(false)
                        void window.api.saveFile(path, draft).then(() => window.api.openFile(path)).then((s) => {
                          useAppStore.getState().hydrate(s as never)
                          setEditing(false)
                        })
                      }}
                    >
                      保存
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenu(false)
                      void navigator.clipboard.writeText(path)
                    }}
                  >
                    复制路径
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenu(false)
                      void window.api.revealFile(path)
                    }}
                  >
                    在资源管理器中显示
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenu(false)
                      setSettingsOpen(true, 'knowledge')
                    }}
                  >
                    知识库
                  </button>
                </div>
              )}
            </div>
            <button type="button" className="file-share" onClick={() => void share()}>
              <ShareArrowIcon />
              {shared ? '已复制' : '分享'}
            </button>
          </div>
        </div>
      )}

      {error && <div className="delivery-error">{error}</div>}
      <div className="delivery-preview">
        {!path || hidden ? (
          <div className="delivery-empty">
            {files.length === 0 ? '交付预览区\nAgent 写入文件后将在此打开' : '点击「+」打开文件'}
          </div>
        ) : (
          <FilePreview path={path} text={text} editing={editing && editable} draft={draft} onDraft={setDraft} />
        )}
      </div>

      {pickOpen && (
        <div className="dialog-mask" onClick={() => setPickOpen(false)}>
          <div className="dialog open-file-dialog" onClick={(e) => e.stopPropagation()}>
            <h2>打开工作区文件</h2>
            <label>
              <input
                value={pickPath}
                onChange={(e) => setPickPath(e.target.value)}
                placeholder="相对路径，如 weather.md"
                autoFocus
              />
              <small className="footnote">{cwd}</small>
            </label>
            <div className="dialog-actions">
              <button type="button" className="ghost" onClick={() => setPickOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="accent-btn"
                onClick={() => {
                  const next = pickPath.trim()
                  if (!next) return
                  setPickOpen(false)
                  open(next)
                }}
              >
                打开
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}
