import { Reader } from './Reader'
import { approvalModes } from '@shared/models/conversation'
import { notify, requestText } from '../AppDialog'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Copy, FilePlus2, FolderOpen, Minimize2, Plus, SlidersHorizontal } from 'lucide-react'
import { activeConversation, openDeliveryFile, useAppStore } from '../../stores/app_store'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { FilePreview, previewIsEditable } from './FilePreview'
import { CloseIcon, MaximizeIcon, MonitorIcon, MoreCircleIcon, PanelIcon } from './FileAreaIcons'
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
  const tab = useAppStore((s) => s.deliveryTab)
  const setTab = useAppStore((s) => s.setDeliveryTab)
  const chat = useAppStore(activeConversation)
  const restricted = useAppStore(s => s.ontologyAvailable) && !chat?.ontologyOptOut
  const env = chat?.environment
  const ctx = env?.project
  const work = useAppStore((s) => s.work)
  const local = useAppStore(s => s.localWorkspace)
  const [folder, setFolder] = useState<'work' | 'documents' | 'templates' | 'outputs'>('work')
  const [entries, setEntries] = useState<{ name: string; directory: boolean }[]>([])
  const [dir, cd] = useState('')
  const base = folder === 'work' ? '' : local?.paths[folder] ?? ''
  const directory = [base, dir].filter(Boolean).join('/')
  useEffect(() => {
    setFolder('work')
    cd('')
  }, [chat?.id])
  const [treeError, fail] = useState('')
  useEffect(() => {
    if (tab !== '文件' || !chat?.id) return
    let live = true
    setEntries([])
    fail('')
    void window.api
      .listFiles(chat.id, directory)
      .then((list) => {
        if (live) setEntries(list)
      })
      .catch((e) => {
        if (live) fail(String(e))
      })
    return () => {
      live = false
    }
  }, [tab, directory, chat?.id, env?.cwd, chat?.updatedAt])
  const files = useAppStore((s) => s.deliveredFiles)
  const snippet = useAppStore((s) => s.reading?.snippet != null ? s.reading : undefined)
  const path = useAppStore((s) => s.openDocumentPath)
  const text = useAppStore((s) => s.openDocumentText)
  const error = useAppStore((s) => s.deliveryError)
  const activeId = useAppStore((s) => s.activeId)
  const running = useAppStore((s) => s.turnRunning)
  const cwd = useAppStore((s) => activeConversation(s)?.environment.cwd ?? s.workDirectory)
  const setDeliveryVisible = useAppStore((s) => s.setDeliveryVisible)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [triedPath, setTriedPath] = useState<string | null>(null)
  async function pickWorkspaceFile() {
    const next = await requestText({
      title: '打开工作区文件',
      message: cwd,
      placeholder: '相对路径，如 weather.md',
      action: '打开',
    })
    if (next) open(next)
  }
  const [tabs, setTabs] = useState<string[]>([])
  const [closed, setClosed] = useState<string[]>([])
  const [newMenu, setNewMenu] = useState(false)
  const [moreMenu, setMoreMenu] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [shared, setShared] = useState(false)
  const [hidden, setHidden] = useState(false)
  const editable = !!path && previewIsEditable(path)
  const shownTabs =
    path &&
    !hidden &&
    !closed.some((item) => samePath(item, path)) &&
    !tabs.some((item) => samePath(item, path))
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
      if (keys.length === Object.keys(prev).length && keys.every((key) => prev[key] === next[key]))
        return prev
      return next
    })
  }, [shownTabs])

  useLayoutEffect(() => {
    if (snippet) {
      titleRefs.current.values().next().value?.closest('.file-tabs-list')?.scrollTo({ left: 0 })
    } else if (path && !hidden)
      titleRefs.current
        .get(path)
        ?.closest('.file-tab')
        ?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [path, hidden, tab, snippet])

  useEffect(() => {
    if (wasRunning.current && !running && error) setTriedPath(null)
    wasRunning.current = running
  }, [running, error])

  useEffect(() => {
    if (snippet || path || files.length === 0 || triedPath === files[0].path) return
    if (closed.some((item) => samePath(item, files[0].path))) return
    setTriedPath(files[0].path)
    void openDeliveryFile(activeId, files[0].path, files[0].line)
  }, [activeId, path, files, triedPath, closed, snippet])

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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', close)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', close)
    }
  }, [newMenu, moreMenu])

  const open = (next: string, line?: number) => {
    setClosed((prev) => prev.filter((item) => !samePath(item, next)))
    setHidden(false)
    setTabs((prev) => (prev.some((item) => samePath(item, next)) ? prev : [...prev, next]))
    void openDeliveryFile(activeId, next, line)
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
        {tab === '交付成果' ? (
          <>
            <div className="file-tabs-list">
              {snippet && (
                <div className="file-tab active">
                  <FileTypeIcon path={snippet.path} size={18} />
                  <span>{snippet.path}</span>
                  <button title="关闭消息片段" onClick={() => useAppStore.setState({ reading: undefined })}><CloseIcon /></button>
                </div>
              )}
              {!snippet && !shownTabs.length && <span className="file-tab active">交付成果</span>}
              {shownTabs.map((tab) => {
                const active = !snippet && !!path && samePath(path, tab)
                return (
                  <div key={tab} className={`file-tab${active ? ' active' : ''}`} title={basename(tab)}>
                    <button type="button" className="file-tab-main" onClick={() => open(tab)}>
                      <FileTypeIcon path={tab} size={19} />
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
                    <button
                      type="button"
                      className="file-tab-close"
                      title="关闭"
                      onClick={() => closeTab(tab)}
                    >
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
                      void pickWorkspaceFile()
                    }}
                  >
                    打开工作区文件
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewMenu(false)
                      setTab('文件')
                    }}
                  >
                    文件
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewMenu(false)
                      setTab('运行环境')
                    }}
                  >
                    运行环境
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
                      <FileTypeIcon path={file.path} size={18} />
                      <span>{file.basename}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <nav className="delivery-pages">
            {['交付成果', '文件', '运行环境'].map((name) => (
              <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
                {name}
              </button>
            ))}
          </nav>
        )}
        <div className="file-tabs-actions">
          <button type="button" title={expanded ? '退出全屏' : '全屏'} onClick={() => setExpanded((v) => !v)}>
            {expanded ? <Minimize2 size={16} /> : <MaximizeIcon />}
          </button>
          <button type="button" title="收起文件区域" onClick={() => setDeliveryVisible(false)}>
            <PanelIcon />
          </button>
        </div>
      </div>

      {tab === '运行环境' ? (
        <section className="runtime-info">
          <h3>{work.account?.name || '本地员工'}</h3>
          <p>{[ctx?.projectTitle, ctx?.taskTitle].filter(Boolean).join(' / ') || '个人对话'}</p>
          <dl>
            {Object.entries({
              模型: env?.model,
              执行权限: restricted ? '项目本体模式，本地文件只读' : approvalModes[chat?.approvalMode ?? 'ask'].name,
              [ctx ? '项目工作目录' : '个人对话工作目录']: cwd,
              专家: env?.localExpert ? env.localExpert + ' · 本机' : env?.expertRole,
              ...(local && { 本机资料: local.paths.documents, 交付成果: local.paths.outputs,
                本地能力: local.items.filter(i => i.kind !== 'experts').map(i => i.name).join('、') }),
              项目技能引用: ctx?.skillIds.map((k) => work.catalog?.skills?.[k]?.name || k).join('、'),
              连接器配置: ctx?.connectorIds.map((k) => work.catalog?.connectors?.[k]?.name || k).join('、'),
              知识引用: ctx?.projectTitle || env?.knowledgeBaseLabel,
            }).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || '未选择'}</dd>
              </div>
            ))}
          </dl>
          <small>实际执行前重新核对项目权限和可用能力。</small>
          {!!chat?.messages.length && !chat.threadId && <p>历史消息可查看，下一轮将启用新上下文。</p>}
        </section>
      ) : tab === '文件' ? (
        <div className="workspace-tree">
          {local && <nav aria-label="本地目录">
            {([['work','工作'], ['documents','本机资料'], ['outputs','成果'], ['templates','模板']] as const).map(([key,label]) =>
              <button key={key} aria-pressed={folder === key} onClick={() => { setFolder(key); cd('') }}>{label}</button>
            )}
          </nav>}
          <small>{[base || cwd, dir].filter(Boolean).join('/')}</small>
          {local && !treeError && !entries.length && <p>此目录暂无文件</p>}
          {dir && <button onClick={() => cd(dir.split('/').slice(0, -1).join('/'))}>← 返回上级目录</button>}
          {treeError && <div role="alert">{treeError}</div>}
          {entries.map((entry) => (
            <button
              key={entry.name}
              onClick={() => {
                const next = [dir, entry.name].filter(Boolean).join('/')
                if (entry.directory) cd(next)
                else {
                  setTab('交付成果')
                  open([base, next].filter(Boolean).join('/'))
                }
              }}
            >
              {entry.directory ? <FolderOpen size={17} /> : <FileTypeIcon path={entry.name} size={18} />}
              {entry.name}
            </button>
          ))}
        </div>
      ) : (
        <>
          {!snippet && path && !hidden && (
            <div className="file-toolbar">
              <div className="file-toolbar-name">
                <FileTypeIcon path={path} size={22} />
                <span title={basename(path)}>{basename(path)}</span>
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
                <button
                  type="button"
                  title="在资源管理器中显示"
                  onClick={() => void window.api.revealFile(activeId, path)}
                >
                  <FolderOpen size={16} />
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
                            void window.api
                              .saveFile(activeId, path, draft)
                              .then(() => {
                                setEditing(false)
                                return openDeliveryFile(activeId, path)
                              })
                              .catch((error) => notify(String(error)))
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
                          void window.api.revealFile(activeId, path)
                        }}
                      >
                        在资源管理器中显示
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenu(false)
                          setTab('文件')
                        }}
                      >
                        浏览文件
                      </button>
                    </div>
                  )}
                </div>
                <button type="button" className="file-share" onClick={() => void share()}>
                  <Copy size={14} />
                  {shared ? '已复制' : '复制路径'}
                </button>
              </div>
            </div>
          )}

          {!snippet && error && <div className="delivery-error" role="alert">{error.includes('PathNotFound') ? '找不到引用文件，请确认它是否已移动或重命名。' : error}</div>}
          <div className="delivery-preview">
            {snippet ? (
              <Reader key={'snippet:' + snippet.path + snippet.snippet} path={snippet.path} text={snippet.snippet!}
                snippet={snippet.snippet} onQuote={() => setExpanded(false)} />
            ) : !path || hidden ? (
              <div className="delivery-empty">
                <button onClick={() => void pickWorkspaceFile()}>
                  <FilePlus2 size={20} />
                  打开工作区文件
                </button>
                <button onClick={() => setTab('文件')}>
                  <FolderOpen size={20} />
                  浏览文件
                </button>
                <button onClick={() => setTab('运行环境')}>
                  <SlidersHorizontal size={20} />
                  运行环境
                </button>
                <p>{files.length ? '点击「+」重新打开交付文件' : 'Agent 改动或引用的文件会出现在这里'}</p>
              </div>
            ) : !editing || !editable ? (
              <Reader key={path} path={path} text={text} onQuote={() => setExpanded(false)} />
            ) : (
              <FilePreview
                path={path}
                text={text}
                editing={editing && editable}
                draft={draft}
                onDraft={setDraft}
              />
            )}
          </div>
        </>
      )}
    </aside>
  )
}
