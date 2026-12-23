import { validDestination, type Asset } from '@shared/models/project_asset'
import { AppDialog, ask, notify } from '../AppDialog'
import { useLayoutEffect, useRef, useState, type DragEvent, type FormEvent, type MouseEvent } from 'react'
import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Files,
  RefreshCw,
  Search,
  Upload,
  Trash2,
  X,
} from 'lucide-react'
import { useAppStore } from '../../stores/app_store'
import { FileTypeIcon } from '../delivery/MarkdownFileIcon'
import { AssetDocument, assetName, assetSize, discardAssetDrafts, hasAssetDraft } from './AssetDocument'
import type { Project } from '@shared/models/project'
import { projectDate } from './ProjectDetails'
import { assetLimit, readDataUrl } from './assetFiles'
import './assets.css'

const accept = '.md,.markdown,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.pdf'

type Menu = { item?: Asset; x: number; y: number }
type Action = 'folder' | 'file' | 'upload'
type Props = {
  assets: Asset[]
  project: string
  title: string
  owner: boolean
  status?: string
  conflict?: Project['assetConflict']
}
export function ProjectAssets({ assets, project, title, owner, status, conflict }: Props) {
  const scope = useAppStore((s) => [s.cloudBaseUrl, s.cloudWorkspaceId, s.work.me, project].join('/'))
  const [selected, select] = useState(() => assets.find((a) => a.kind === 'file')?.id ?? '')
  const [editing, setEditing] = useState(false)
  const [opened, expand] = useState<Set<string>>(
    () => new Set(assets.filter((a) => a.kind === 'folder').map((a) => a.id)),
  )
  const [query, search] = useState('')
  const [dialog, setDialog] = useState<{ action: Action; parent: string }>()
  const action = dialog?.action
  const [uploads, setUploads] = useState<File[]>([])
  const [issue, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const current = assets.find((a) => a.id === selected)
  const parent = current?.kind === 'folder' ? current.id : (current?.parent ?? '')
  const folder = assets.find((a) => a.id === parent)
  const term = query.trim().toLowerCase()
  const matches = assets.filter((a) => a.name.toLowerCase().includes(term))
  const [menu, setMenu] = useState<Menu>()
  const panel = useRef<HTMLDivElement>(null)
  const drag = useRef<Asset | null>(null)
  const [drop, setDrop] = useState<{ id: string; position: 'before' | 'inside' | 'after' }>()
  useLayoutEffect(() => {
    const el = panel.current
    if (!el || !menu) return
    el.showPopover()
    el.style.left = Math.max(4, Math.min(menu.x, innerWidth - el.offsetWidth - 4)) + 'px'
    el.style.top = Math.max(4, Math.min(menu.y, innerHeight - el.offsetHeight - 4)) + 'px'
  }, [menu])
  const names = new Set<string>()
  const duplicates = new Set<string>()
  const children = new Map<string, Asset[]>()
  for (const a of assets) {
    if (names.has(a.name)) duplicates.add(a.name)
    names.add(a.name)
    const dir = a.parent || ''
    if (!children.has(dir)) children.set(dir, [])
    children.get(dir)!.push(a)
  }
  for (const items of children.values()) {
    items.sort(
      (a, b) =>
        (a.sortIndex ?? Infinity) - (b.sortIndex ?? Infinity) ||
        Number(b.kind === 'folder') - Number(a.kind === 'folder') ||
        a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
    )
  }
  const contents = children.get(parent) ?? []
  function choose(a: Asset, reveal = false) {
    const next = new Set(opened)
    if (a.kind === 'folder') {
      if (next.has(a.id) && !term && !reveal) next.delete(a.id)
      else next.add(a.id)
    }
    if (term) {
      search('')
      let ancestor = a.parent
      while (ancestor) {
        next.add(ancestor)
        ancestor = assets.find((item) => item.id === ancestor)?.parent
      }
    }
    expand(next)
    select(a.id)
    if (selected !== a.id) setEditing(false)
  }
  function context(e: MouseEvent<HTMLButtonElement>, item?: Asset) {
    if (!owner || busy) return
    e.preventDefault()
    e.currentTarget.focus()
    setMenu({ item, x: e.clientX, y: e.clientY })
  }
  function createHere(action: 'file' | 'folder') {
    if (menu?.item) choose(menu.item, true)
    else select('')
    setMenu(undefined)
    open(action, [], menu?.item?.id ?? '')
  }
  async function remove(item: Asset) {
    setMenu(undefined)
    if (!owner || busy) return
    const targets = [item]
    for (const target of targets) targets.push(...(children.get(target.id) ?? []))
    const ids = targets.map((a) => a.id)
    const count = ids.length - 1
    const draft = ids.some((id) => hasAssetDraft(scope, id))
    if (
      !(await ask({
        title: item.kind === 'folder' ? '删除文件夹？' : '删除文件？',
        message:
          '将从项目中永久删除「' +
          item.name +
          '」' +
          (count ? '及其中的 ' + count + ' 项内容' : '') +
          '。' +
          (draft ? '未保存的修改也会丢失。' : '') +
          '此操作无法撤销。',
        action: '确认删除',
        danger: true,
      }))
    )
      return
    setBusy(true)
    try {
      const versions = Object.fromEntries(targets.map((a) => [a.id, a.version]))
      await window.api.workRequest({ op: 'asset_delete', project, id: item.id, versions, confirm: true })
      discardAssetDrafts(scope, ids)
      select((active) => (ids.includes(active) ? (item.parent ?? '') : active))
    } catch (e) {
      notify(String(e), '删除失败')
    } finally {
      setBusy(false)
    }
  }
  async function resolveConflict() {
    if (!conflict || busy) return
    if (assets.some((a) => hasAssetDraft(scope, a.id))) return notify('请先保存正在编辑的文档。')
    const confirmed = await ask({
      title: '保留本机副本并重新同步？',
      message:
        '将备份待同步文件的各版正文，然后按云端目录恢复。此项目的 ' +
        conflict.count +
        ' 项待同步操作将取消，包括新建、删除和排序。',
      action: '备份并恢复',
    })
    if (!confirmed) return
    setBusy(true)
    try {
      const { backup } = (await window.api.workRequest({
        op: 'asset_resolve',
        project,
        confirm: true,
        last: conflict.last,
      })) as { backup: string }
      select('')
      if (backup) notify('本机修改已备份到 ' + backup, '已恢复同步')
    } catch (e) {
      notify(String(e), '未能恢复同步')
    } finally {
      setBusy(false)
    }
  }

  function dropTarget(target?: Asset) {
    const id = target?.id ?? ''
    return {
      'data-drop': drop?.id === id ? drop.position : undefined,
      onDragOver(e: DragEvent<HTMLButtonElement>) {
        const from = drag.current
        if (!from || !owner || busy || term || from.id === id) return
        const rect = e.currentTarget.getBoundingClientRect()
        const y = rect.height ? (e.clientY - rect.top) / rect.height : 0.5
        const inside = !target || (target.kind === 'folder' && y >= 0.25 && y <= 0.75)
        const parent = inside ? id : (target?.parent ?? '')
        if (!validDestination(assets, from.id, parent)) {
          if (drop) setDrop(undefined)
          return
        }
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const position = inside ? 'inside' : y < 0.5 ? 'before' : 'after'
        if (drop?.id !== id || drop.position !== position) setDrop({ id, position })
      },
      onDragLeave(e: DragEvent<HTMLButtonElement>) {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
          setDrop(undefined)
      },
      onDrop(e: DragEvent<HTMLButtonElement>) {
        const from = drag.current
        if (!from || !owner || busy || term || drop?.id !== id) return
        e.preventDefault()
        drag.current = null
        setDrop(undefined)
        const parent = drop.position === 'inside' ? id : (target?.parent ?? '')
        const siblings = children.get(parent) ?? []
        const ids = siblings.map((a) => a.id).filter((key) => key !== from.id)
        if (drop.position === 'inside') ids.push(from.id)
        else ids.splice(ids.indexOf(id) + Number(drop.position === 'after'), 0, from.id)
        const source = from.parent ?? ''
        if (parent === source && ids.every((key, i) => siblings[i]?.id === key)) return
        const action =
          parent === source ? { op: 'asset_reorder' } : { op: 'asset_move', id: from.id, from: source }
        setBusy(true)
        void window.api
          .workRequest({ ...action, project, parent, ids })
          .then(() => {
            if (parent) expand((old) => new Set(old).add(parent))
          })
          .catch((error) => notify(String(error), '移动失败'))
          .finally(() => setBusy(false))
      },
    }
  }
  function open(action: Action, list: File[] = [], destination = parent) {
    fail('')
    setDialog({ action, parent: destination })
    setUploads(list)
  }
  function close() {
    setDialog(undefined)
    setUploads([])
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !owner || !dialog) return
    const { parent, action } = dialog
    if (parent && !assets.some((a) => a.id === parent)) return fail('文件夹已移除，请重新选择')
    fail('')
    setBusy(true)
    try {
      const create = (fields: Record<string, unknown>) =>
        window.api.workRequest({ op: 'asset_create', project, parent, ...fields }) as Promise<{ id: string }>
      let id = ''
      if (action === 'upload') {
        for (const file of uploads) {
          if (!accept.split(',').some((ext) => file.name.toLowerCase().endsWith(ext)))
            throw Error('不支持的文件格式：' + file.name)
          if (file.size > assetLimit) throw Error(file.name + ' 超过 10 MB')
        }
        for (const file of uploads) {
          const result = await create({
            kind: 'file',
            name: file.name,
            data: (await readDataUrl(file)).split(',')[1],
            confirm: true,
          })
          if (!id) id = result.id
          setUploads((rest) => rest.slice(1))
        }
      } else {
        let name = field.current!.value.trim()
        if (!name) throw Error('请输入名称')
        if (action === 'file' && !/\.(md|markdown)$/i.test(name)) name += '.md'
        id = (await create({ kind: action, name })).id
      }
      expand(new Set([...opened, parent, id]))
      search('')
      select(id)
      setEditing(action === 'file')
      close()
    } catch (error) {
      fail(String(error))
    } finally {
      setBusy(false)
    }
  }
  function row(a: Asset, depth: number) {
    const dir = a.kind === 'folder'
    const expanded = opened.has(a.id)
    const Icon = expanded ? FolderOpen : Folder
    const Toggle = expanded ? ChevronDown : ChevronRight
    const name = assetName(a)
    return (
      <li key={a.id}>
        <button
          type="button"
          className="asset-item"
          style={{ paddingLeft: 10 + Math.min(depth, 7) * 14 }}
          aria-current={selected === a.id ? 'true' : undefined}
          aria-expanded={dir && !term ? expanded : undefined}
          onClick={() => choose(a)}
          onContextMenu={(e) => context(e, a)}
          onKeyDown={(e) => {
            if (e.key === 'Delete' && !e.repeat) void remove(a)
          }}
          draggable={owner && !busy && !term}
          onDragStart={(e) => {
            drag.current = a
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('application/x-project-asset', a.id)
          }}
          {...dropTarget(a)}
          onDragEnd={() => {
            drag.current = null
            setDrop(undefined)
          }}
          title={name + ' · ' + projectDate(a.updatedAt)}
        >
          {dir ? (
            <>
              <Toggle size={13} />
              <Icon className="asset-folder" size={18} />
            </>
          ) : (
            <>
              <span className="asset-indent" />
              <FileTypeIcon path={name} size={19} />
            </>
          )}
          <span className="asset-label">
            <span>{a.name}</span>
            {duplicates.has(a.name) && <time>{projectDate(a.updatedAt)}</time>}
          </span>
        </button>
        {!term && dir && expanded && tree(a.id, depth + 1)}
      </li>
    )
  }
  function tree(id: string, depth: number): React.ReactNode {
    const items = children.get(id) ?? []
    return items.length ? <ul>{items.map((a) => row(a, depth))}</ul> : null
  }
  const heading = action === 'folder' ? '新建文件夹' : action === 'file' ? '新建 Markdown 文档' : '上传到项目'
  return (
    <div className="asset-space">
      <aside className="asset-nav" aria-label="项目文件">
        {owner && (
          <div className="asset-tools">
            <button className="project-btn primary" onClick={() => open('file')}>
              <FilePlus2 size={16} />
              新建文档
            </button>
            <button
              className="project-btn"
              title="新建文件夹"
              aria-label="新建文件夹"
              onClick={() => open('folder')}
            >
              <FolderPlus size={17} />
            </button>
            <button
              className="project-btn"
              title="上传文件"
              aria-label="上传文件"
              onClick={() => picker.current?.click()}
            >
              <Upload size={16} />
            </button>
            <input
              type="file"
              hidden
              multiple
              accept={accept}
              ref={picker}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? [])
                e.target.value = ''
                if (files.length) open('upload', files)
              }}
            />
          </div>
        )}
        <div className="asset-search-row">
          <div className="project-search">
            <Search size={15} />
            <input
              placeholder="搜索文件和文件夹"
              aria-label="搜索文件和文件夹"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query && (
              <button aria-label="清除搜索" onClick={() => search('')}>
                <X size={14} />
              </button>
            )}
          </div>
          <button
            className="project-btn icon-only"
            title="刷新文件"
            aria-label="刷新文件"
            onClick={() =>
              void window.api.workRequest({ op: 'asset_refresh', project }).catch((e) => notify(String(e)))
            }
          >
            <RefreshCw size={15} />
          </button>
        </div>
        <div className="asset-tree" aria-busy={busy}>
          {term ? (
            <ul>{matches.map((a) => row(a, 0))}</ul>
          ) : (
            <>
              <button
                className="asset-item root"
                {...dropTarget()}
                onContextMenu={(e) => context(e)}
                aria-current={!current ? 'true' : undefined}
                onClick={() => select('')}
              >
                <Files size={16} />
                全部文件
              </button>
              {tree('', 0)}
            </>
          )}
          {!matches.length && <p>{term ? '没有匹配的文件' : '还没有项目文件'}</p>}
        </div>
        {owner && menu && (
          <div
            ref={panel}
            className="asset-menu"
            popover="auto"
            aria-label="文件操作"
            onToggle={(e) => {
              if (e.newState === 'closed') setMenu(undefined)
            }}
          >
            {menu.item?.kind !== 'file' && (
              <>
                <button onClick={() => createHere('file')}>
                  <FilePlus2 size={15} />
                  新建文件
                </button>
                <button onClick={() => createHere('folder')}>
                  <FolderPlus size={15} />
                  新建文件夹
                </button>
                {menu.item && <hr />}
              </>
            )}
            {menu.item && (
              <button className="remove" onClick={() => void remove(menu.item!)}>
                <Trash2 size={15} />
                {menu.item.kind === 'folder' ? '删除文件夹' : '删除文件'}
              </button>
            )}
          </div>
        )}
        <footer>
          {owner ? '可编辑' : '只读'}
          {status && ' · ' + status}
          {conflict && owner && (
            <button className="project-btn" disabled={busy} onClick={resolveConflict}>
              处理冲突
            </button>
          )}
        </footer>
      </aside>
      {current?.kind === 'file' ? (
        <AssetDocument
          key={scope + '/' + current.id}
          asset={current}
          scope={scope}
          project={project}
          owner={owner}
          initialEdit={editing}
        />
      ) : (
        <div className="asset-folder-view">
          <h2>
            <FolderOpen size={20} />
            {folder?.name || '全部文件'}
          </h2>
          {contents.length ? (
            contents.map((a) => (
              <button className="asset-list-row" key={a.id} onClick={() => choose(a)}>
                {a.kind === 'folder' ? (
                  <Folder className="asset-folder" size={20} />
                ) : (
                  <FileTypeIcon path={assetName(a)} size={21} />
                )}
                <span>{a.name}</span>
                <small>{a.kind === 'file' && a.size ? assetSize(a.size) : '—'}</small>
                <time>{projectDate(a.updatedAt)}</time>
              </button>
            ))
          ) : (
            <div className="project-empty">
              <FolderOpen size={32} />
              <strong>文件夹为空</strong>
              {owner && <p>新建 Markdown 文档，或上传 PDF、Word、Excel、PPT 文件。</p>}
            </div>
          )}
        </div>
      )}
      {dialog && (
        <AppDialog title={heading} className="asset-dialog" busy={busy} onClose={close}>
          <form className="ui-form" onSubmit={submit}>
            <small>
              保存到　{title} /{' '}
              {dialog.parent
                ? (assets.find((a) => a.id === dialog.parent)?.name ?? '文件夹已移除')
                : '全部文件'}
            </small>
            {action === 'upload' ? (
              <>
                <ul>
                  {uploads.map((f, i) => (
                    <li key={i}>
                      <FileTypeIcon path={f.name} size={19} />
                      <span>{f.name}</span>
                      <small>{assetSize(f.size)}</small>
                    </li>
                  ))}
                </ul>
                <p>
                  确认后先保存到本机，再后台同步给项目成员。支持
                  Markdown、PDF、Word、Excel、PPT，单个文件不超过 10 MB。
                </p>
              </>
            ) : (
              <label>
                {action === 'file' ? '文档名称' : '文件夹名称'}
                <input
                  required
                  disabled={busy}
                  ref={field}
                  maxLength={action === 'file' ? 117 : 120}
                  placeholder={action === 'file' ? '输入名称，自动添加 .md' : '输入文件夹名称'}
                />
              </label>
            )}
            {issue && <p role="alert">{issue}</p>}
            <footer>
              <button type="button" disabled={busy} onClick={() => close()}>
                取消
              </button>
              <button className="ink-btn" disabled={busy}>
                {busy
                  ? action === 'upload'
                    ? '保存中 · 剩余 ' + uploads.length + ' 份'
                    : '正在保存…'
                  : action === 'upload'
                    ? '确认上传'
                    : '创建'}
              </button>
            </footer>
          </form>
        </AppDialog>
      )}
    </div>
  )
}
