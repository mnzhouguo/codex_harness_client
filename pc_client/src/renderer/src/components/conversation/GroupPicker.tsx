import { AppDialog } from '../AppDialog'
import { useEffect, useState } from 'react'
import { activeConversation, useAppStore } from '../../stores/app_store'
import { MaterialIcon } from '../ui/MaterialIcon'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

function samePath(a: string, b: string): boolean {
  return (
    a.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase() ===
    b.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase()
  )
}

function parentOf(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const index = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'))
  return index > 0 ? trimmed.slice(0, index) : trimmed
}

function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

export function GroupPicker() {
  const groups = useAppStore((s) => s.groups) ?? []
  const conversationId = useAppStore((s) => s.activeId)
  const workDirectory = useAppStore((s) => activeConversation(s)?.environment.cwd ?? s.workDirectory)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [parent, setParent] = useState('')
  const [error, setError] = useState('')
  const selected = groups.find((group) => samePath(group.path, workDirectory))

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', escape)
    }
  }, [open])

  const apply = async (patch: Record<string, unknown>) => {
    try {
      const state = await window.api.saveSettings({ ...patch, conversationId })
      useAppStore.getState().hydrate(state as never)
      setError('')
      return true
    } catch (err) {
      setError(messageOf(err))
      return false
    }
  }

  const chooseLocalFolder = async () => {
    setOpen(false)
    const picked = await window.api.openDirectory()
    if (typeof picked === 'string' && picked) await apply({ addLocalFolderGroup: picked })
  }

  const startCreate = () => {
    setOpen(false)
    setName('')
    setParent(parentOf(workDirectory))
    setError('')
    setCreating(true)
  }

  const browseParent = async () => {
    const picked = await window.api.openDirectory()
    if (typeof picked === 'string' && picked) setParent(picked)
  }

  const create = async () => {
    if (await apply({ createGroup: { name, parent } })) setCreating(false)
  }

  const keyword = query.trim().toLowerCase()
  const visible = groups.filter(
    (group) =>
      !keyword || group.name.toLowerCase().includes(keyword) || group.path.toLowerCase().includes(keyword),
  )

  return (
    <div className="group-bar">
      <div className="group-picker" onMouseDown={(event) => event.stopPropagation()}>
        <button
          type="button"
          className="group-trigger"
          title={workDirectory || '选择工作目录'}
          aria-expanded={open}
          onClick={() => {
            setQuery('')
            setError('')
            setOpen((value) => !value)
          }}
        >
          <MaterialIcon name="folderOutlined" size={16} />
          <span>{selected?.name || '选择分组'}</span>
          <WorkspaceIcon name="chevronDown" size={14} />
        </button>
        {open && (
          <div className="group-menu" role="menu">
            <label className="group-search">
              <MaterialIcon name="search" size={16} />
              <input
                autoFocus
                value={query}
                placeholder="搜索分组"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div className="group-list">
              {visible.map((group) => (
                <button
                  key={group.path}
                  type="button"
                  role="menuitem"
                  title={group.path}
                  className={samePath(group.path, workDirectory) ? 'selected' : ''}
                  onClick={() => {
                    setOpen(false)
                    void apply({ selectGroup: group.path })
                  }}
                >
                  <MaterialIcon name="folderOutlined" size={17} />
                  <span>{group.name}</span>
                </button>
              ))}
              {visible.length === 0 && (
                <div className="group-empty">{groups.length ? '没有匹配的分组' : '暂无分组'}</div>
              )}
            </div>
            <div className="group-divider" />
            <button type="button" role="menuitem" onClick={startCreate}>
              <MaterialIcon name="folderOutlined" size={17} />
              <span className="group-plus">+</span>
              <span>新建分组</span>
            </button>
            <button type="button" role="menuitem" onClick={() => void chooseLocalFolder()}>
              <MaterialIcon name="folderOpenOutlined" size={17} />
              <span>选择本地文件夹</span>
            </button>
          </div>
        )}
      </div>
      {error && !creating && <span className="group-error">{error}</span>}
      {creating && (
        <AppDialog title="新建分组" onClose={() => setCreating(false)}>
          <form
            className="ui-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) void create()
            }}
          >
            <label>
              分组名称
              <input
                autoFocus
                value={name}
                placeholder="输入分组名称"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              保存位置
              <span className="group-parent">
                <input value={parent} onChange={(event) => setParent(event.target.value)} />
                <button type="button" className="ghost" onClick={() => void browseParent()}>
                  浏览
                </button>
              </span>
            </label>
            <p className="faint">将在保存位置下创建同名文件夹，并作为当前工作目录。</p>
            {error && <p className="group-error">{error}</p>}
            <footer>
              <button type="button" className="ghost" onClick={() => setCreating(false)}>
                取消
              </button>
              <button className="ink-btn" disabled={!name.trim()}>
                创建
              </button>
            </footer>
          </form>
        </AppDialog>
      )}
    </div>
  )
}
