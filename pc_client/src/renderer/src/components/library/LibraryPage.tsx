import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  BriefcaseBusiness,
  ChevronDown,
  Clock3,
  Ellipsis,
  FilePlus2,
  Folder,
  FolderPlus,
  Library,
  Megaphone,
  Monitor,
  PanelLeft,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { assetKey, type TaskOutput } from '@shared/models/library'
import { useAppStore } from '../../stores/app_store'
import { ask, notify } from '../AppDialog'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { AssetDocument, discardAssetDrafts, hasAssetDraft } from '../work/AssetDocument'
import { accept, CreateAssetDialog, type AssetCreation } from '../work/CreateAssetDialog'
import { canEdit, entries, fileType, timeLabel, types, type Entry } from './library'
import { TaskGroups } from './TaskGroups'
import '../work/assets.css'
import './library.css'

const sections = [
  ['最近', Clock3],
  ['来自任务', Folder],
  ['我的资料', Library],
  ['团队资料', BriefcaseBusiness],
] as const
type Section = (typeof sections)[number][0]
const tabs = ['最近访问', '与我共享', '我的收藏'] as const
type Tab = (typeof tabs)[number]
type Menu = { x: number; y: number; key?: string }

export function LibraryPage() {
  const navigate = useNavigate()
  const { work, personal, conversations, cloudBaseUrl, cloudWorkspaceId, runningId } = useAppStore()
  const [section, select] = useState<Section>('最近')
  const [tab, switchTab] = useState<Tab>('最近访问')
  const [collapsed, collapse] = useState(false)
  const [searching, search] = useState(false)
  const [query, setQuery] = useState('')
  const [type, filter] = useState(types[0])
  const [projectId, setProject] = useState('')
  const [parent, setParent] = useState('')
  const [preview, setPreview] = useState('')
  const [dialog, setDialog] = useState<AssetCreation>()
  const [outputs, setOutputs] = useState<TaskOutput[]>()
  const [menu, setMenu] = useState<Menu>()
  const panel = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [checked, check] = useState<string[]>([])
  const recent = section === '最近'
  const tasks = section === '来自任务'
  const team = section === '团队资料'
  const project = team ? work.projects?.find((p) => p.id === projectId) : undefined
  const assets = (team ? project?.assets : personal?.assets) ?? []
  const folder = assets.find((a) => a.id === parent && a.kind === 'folder')
  const term = query.trim().toLowerCase()
  const visits = personal?.visits ?? {}
  const favorites = new Set(personal?.favorites)
  const all = entries({ work, personal, conversations }, outputs ?? [])
  const current = all.find((row) => row.key === preview)
  const target = all.find((row) => row.key === menu?.key)
  const access = recent && tab === '最近访问' && !searching
  const scope = [cloudBaseUrl, cloudWorkspaceId, work.me, current?.project?.id ?? ''].join('/')
  const date = (row: Entry) => (access ? visits[row.key] : row.updatedAt)
  const rows = all
    .filter((row) => {
      if (type !== types[0] && fileType(row) !== type) return false
      if (term && ![row.name, row.location, row.owner].some((s) => s.toLowerCase().includes(term)))
        return false
      if (tasks) return !!row.output
      if (recent) {
        if (searching) return true
        if (tab === '我的收藏') return favorites.has(row.key)
        if (tab === '与我共享')
          return !!row.project && row.project.owner !== work.me && row.asset?.kind === 'file'
        return !!visits[row.key]
      }
      if (!row.asset || !!row.project !== team) return false
      if (team && !project) return row.asset.kind === 'file'
      return row.project?.id === project?.id && (term || (row.asset.parent ?? '') === parent)
    })
    .sort((a, b) => date(b) - date(a))
  const selected = rows.filter((row) => checked.includes(row.key))
  const unstar = selected.every((row) => favorites.has(row.key))

  useEffect(() => {
    let active = true
    void window.api.libraryOutputs().then(
      (files) => {
        if (active) setOutputs(files)
      },
      (e) => {
        if (active) {
          setOutputs([])
          notify(String(e), '读取任务文件失败')
        }
      },
    )
    return () => {
      active = false
    }
  }, [runningId])
  useLayoutEffect(() => {
    if (!panel.current || !menu) return
    const el = panel.current
    el.showPopover()
    el.style.left = Math.max(4, Math.min(menu.x - el.offsetWidth, innerWidth - el.offsetWidth - 4)) + 'px'
    el.style.top = Math.max(4, Math.min(menu.y, innerHeight - el.offsetHeight - 4)) + 'px'
  }, [menu])

  function go(next: Section, project = '', parent = '') {
    select(next)
    switchTab('最近访问')
    setProject(project)
    setParent(parent)
    setPreview('')
    search(false)
    setQuery('')
    filter(types[0])
    check([])
  }
  function showMenu(e: MouseEvent<HTMLButtonElement>, key?: string) {
    const rect = e.currentTarget.getBoundingClientRect()
    setMenu({ x: rect.right, y: rect.bottom + 4, key })
  }
  async function open(row: Entry) {
    if (row.output) {
      try {
        const { conversation, path } = row.output
        await window.api.selectConversation(conversation)
        const snap = await window.api.openFile(conversation, path)
        useAppStore.getState().hydrate(snap)
        if (snap.deliveryError) throw Error(snap.deliveryError)
        useAppStore.getState().setDeliveryTab('交付成果')
        navigate('/', { state: { deliveryId: conversation } })
      } catch (error) {
        notify(String(error), '无法打开任务文件')
      }
    } else if (row.asset?.kind === 'folder') {
      go(row.project ? '团队资料' : '我的资料', row.project?.id, row.asset.id)
    } else setPreview(row.key)
  }
  async function star(keys: string[], favorite: boolean) {
    try {
      await window.api.workRequest({ op: 'asset_favorite', project: null, keys, favorite })
      check([])
    } catch (e) {
      notify(String(e))
    }
  }
  async function remove(row: Entry) {
    if (!row.asset || row.project) return
    const items = [row.asset]
    for (const item of items) items.push(...(personal?.assets.filter((a) => a.parent === item.id) ?? []))
    const ids = items.map((a) => a.id)
    const draft = ids.some((id) => hasAssetDraft(scope, id))
    if (
      !(await ask({
        title: '删除个人资料？',
        danger: true,
        action: '确认删除',
        message:
          '将永久删除「' +
          row.name +
          '」' +
          (items.length > 1 ? '及其中的 ' + (items.length - 1) + ' 项内容' : '') +
          '。' +
          (draft ? '未保存的修改也会丢失。' : '') +
          '此操作无法撤销。',
      }))
    )
      return
    try {
      const versions = Object.fromEntries(items.map((a) => [a.id, a.version]))
      await window.api.workRequest({
        op: 'asset_delete',
        project: null,
        id: row.asset.id,
        versions,
        confirm: true,
      })
      discardAssetDrafts(scope, ids)
    } catch (e) {
      notify(String(e))
    }
  }

  function renderRow(row: Entry) {
    const starred = favorites.has(row.key)
    const picked = checked.includes(row.key)
    return (
      <div key={row.key} className="lib-line" data-selected={picked || target === row}>
        {!tasks && (
          <input
            type="checkbox"
            aria-label={'选择 ' + row.name}
            checked={picked}
            onChange={() => check(picked ? checked.filter((k) => k !== row.key) : [...checked, row.key])}
          />
        )}
        <button className="lib-name" title={row.output?.path ?? row.name} onClick={() => void open(row)}>
          {row.asset?.kind === 'folder' ? (
            <Folder size={19} fill="#43acfa" color="#43acfa" />
          ) : (
            <FileTypeIcon path={row.name} size={20} />
          )}
          <span>{row.name}</span>
        </button>
        <button
          className="lib-star"
          aria-label={(starred ? '取消收藏 ' : '收藏 ') + row.name}
          aria-pressed={starred}
          onClick={() => void star([row.key], !starred)}
        >
          <Star size={15} fill={starred ? 'currentColor' : 'none'} />
        </button>
        <span title={tasks ? undefined : row.owner}>{tasks ? '产物' : row.owner}</span>
        <span title={row.output?.path ?? row.location}>
          {tasks ? (
            <>
              <Monitor size={15} />
              这台电脑
            </>
          ) : (
            row.location
          )}
        </span>
        <time title={new Date(date(row)).toLocaleString()}>{timeLabel(date(row), tasks)}</time>
        <button
          className="lib-dots"
          aria-label={'更多操作 ' + row.name}
          onClick={(e) => showMenu(e, row.key)}
        >
          <Ellipsis size={17} />
        </button>
      </div>
    )
  }
  const showSearch = searching || !recent
  const showFolders = !tasks && (!team || project) && (!recent || searching || tab === '我的收藏')
  const canCreate = !tasks && (!team || (!!project && canEdit(project, work.me)))
  const empty =
    term || type !== types[0]
      ? '没有匹配的文件'
      : tasks
        ? '暂无任务产物'
        : recent && !searching
          ? { 最近访问: '暂无最近访问的文件', 与我共享: '暂无共享文件', 我的收藏: '暂无收藏' }[tab]
          : team
            ? '暂无项目文件'
            : '暂无资料'

  return (
    <div className="lib">
      {!collapsed && (
        <aside className="lib-side" aria-label="资料库导航">
          <header>
            <h1>资料库</h1>
            <button
              className="project-btn icon-only"
              aria-label="搜索资料库"
              onClick={() => {
                go('最近')
                search(true)
              }}
            >
              <Search size={16} />
            </button>
            <button
              className="project-btn icon-only"
              aria-label="资料库说明"
              onClick={() =>
                notify(
                  '来自任务按对话汇总产物。我的资料仅保存在本机。团队资料按项目权限共享，项目成员可查看。',
                  '资料库说明',
                )
              }
            >
              <Megaphone size={16} />
            </button>
          </header>
          {sections.map(([label, Icon]) => (
            <button
              key={label}
              className="nav-row"
              aria-current={section === label}
              onClick={() => go(label)}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </aside>
      )}
      <main className="lib-main">
        <header className="lib-bar">
          <button
            className="project-btn icon-only"
            aria-label={collapsed ? '展开资料库导航' : '收起资料库导航'}
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft size={16} />
          </button>
          {current || folder ? (
            <button
              className="lib-back"
              onClick={() => (current ? setPreview('') : go(section, projectId, folder?.parent))}
            >
              <ArrowLeft size={16} />
              返回
            </button>
          ) : null}
          <h2>{folder?.name || (searching ? '搜索资料库' : section)}</h2>
          {!current && (
            <>
              {team && (
                <select
                  className="project-btn lib-project"
                  aria-label="选择项目"
                  value={project?.id ?? ''}
                  onChange={(e) => go(section, e.target.value)}
                >
                  <option value="">全部项目</option>
                  {work.projects?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              )}
              {showSearch && (
                <div className="project-search lib-search">
                  <Search size={15} />
                  <input
                    autoFocus={searching}
                    value={query}
                    placeholder={tasks ? '搜索任务文件' : '搜索资料'}
                    onChange={(e) => {
                      setQuery(e.target.value)
                      check([])
                    }}
                  />
                  {(query || searching) && (
                    <button
                      aria-label="清除搜索"
                      onClick={() => {
                        setQuery('')
                        search(false)
                        check([])
                        filter(types[0])
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              )}
              <label className="lib-filter">
                <select
                  aria-label="文件类型"
                  className="project-btn"
                  value={type}
                  onChange={(e) => {
                    filter(e.target.value)
                    check([])
                  }}
                >
                  {types
                    .filter((t) => t !== '文件夹' || showFolders)
                    .map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                </select>
                <ChevronDown size={14} />
              </label>
              {canCreate && (
                <button className="ink-btn" onClick={(e) => showMenu(e)}>
                  <Plus size={16} />
                  新建
                </button>
              )}
            </>
          )}
        </header>
        {current?.asset ? (
          <AssetDocument
            key={current.key}
            project={current.project?.id ?? null}
            scope={scope}
            asset={current.asset}
            owner={canEdit(current.project, work.me)}
            initialEdit
          />
        ) : (
          <>
            {recent && !searching && (
              <div className="lib-tabs">
                {tabs.map((t) => (
                  <button
                    key={t}
                    aria-pressed={t === tab}
                    onClick={() => {
                      switchTab(t)
                      check([])
                      filter(types[0])
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
            {(team || tab === '与我共享') && work.error && (
              <p role="alert" className="asset-alert">
                {work.error}
              </p>
            )}
            {project?.assetStatus && project.assetStatus !== '已同步' && (
              <p className="lib-status">{project.assetStatus}</p>
            )}
            {personal?.assetStatus.startsWith('无法') && (
              <p role="alert" className="asset-alert">
                {personal.assetStatus}
              </p>
            )}
            {selected.length > 0 && (
              <div className="lib-selection">
                已选择 {selected.length} 项
                <button
                  className="project-btn"
                  onClick={() =>
                    void star(
                      selected.map((a) => a.key),
                      !unstar,
                    )
                  }
                >
                  {unstar ? '取消收藏' : '收藏'}
                </button>
                <button onClick={() => check([])}>取消选择</button>
              </div>
            )}
            <div
              className={'lib-list' + (tasks ? ' by-task' : '')}
              key={[section, tab, type, query, parent, projectId].join('/')}
            >
              <div className="lib-line lib-columns">
                <span>名称</span>
                <span>{tasks ? '来源' : '所有者'}</span>
                <span>{tasks ? '存储位置' : '位置'}</span>
                <span>{access ? '访问时间' : '更新时间'}</span>
              </div>
              {rows.length ? (
                tasks ? (
                  <TaskGroups rows={rows} render={renderRow} />
                ) : (
                  rows.map(renderRow)
                )
              ) : (
                <div className="lib-empty">
                  <BookOpen size={32} strokeWidth={1.4} />
                  <strong>{!outputs && (tasks || recent) ? '正在读取文件…' : empty}</strong>
                  {access && !term && type === types[0] && outputs && (
                    <button className="project-btn" onClick={() => go('来自任务')}>
                      查看任务产物
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </main>
      <input
        type="file"
        ref={picker}
        hidden
        multiple
        accept={accept}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) setDialog({ action: 'upload', parent, files })
        }}
      />
      {menu && (
        <div
          className="asset-menu"
          ref={panel}
          popover="auto"
          onToggle={(e) => {
            if (e.newState === 'closed') setMenu(undefined)
          }}
          onClick={() => setMenu(undefined)}
        >
          {target ? (
            <>
              <button onClick={() => void open(target)}>
                <BookOpen size={15} />
                打开
              </button>
              <button onClick={() => void star([target.key], !favorites.has(target.key))}>
                <Star size={15} />
                {favorites.has(target.key) ? '取消收藏' : '收藏'}
              </button>
              {target.asset && !target.project && (
                <button className="remove" onClick={() => void remove(target)}>
                  <Trash2 size={15} />
                  删除
                </button>
              )}
            </>
          ) : (
            !menu.key && (
              <>
                <button onClick={() => setDialog({ action: 'file', parent })}>
                  <FilePlus2 size={16} />
                  新建文档
                </button>
                <button onClick={() => setDialog({ action: 'folder', parent })}>
                  <FolderPlus size={16} />
                  新建文件夹
                </button>
                <button onClick={() => picker.current?.click()}>
                  <Upload size={16} />
                  {team ? '上传文件' : '导入文件'}
                </button>
              </>
            )
          )}
        </div>
      )}
      {dialog && canCreate && (
        <CreateAssetDialog
          dialog={dialog}
          assets={assets}
          project={project?.id ?? null}
          title={project?.title ?? '我的资料'}
          close={() => setDialog(undefined)}
          created={(id) => {
            setDialog(undefined)
            go(team ? '团队资料' : '我的资料', projectId, dialog.action === 'folder' ? id : parent)
            if (dialog.action !== 'folder') setPreview(assetKey(project?.id ?? null, id))
          }}
        />
      )}
    </div>
  )
}
