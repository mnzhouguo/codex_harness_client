import type { Asset } from '@shared/models/project_asset'
import { ask } from '../AppDialog'
import { useEffect, useState, lazy, Suspense, type ReactNode } from 'react'
import { Download, Save, FileQuestion, RefreshCw } from 'lucide-react'
import { base64ToBytes, previewKind } from '@shared/filePreviewKind'
import { DocumentPreview } from '../preview/DocumentPreview'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { projectDate } from './ProjectDetails'

const AssetMarkdown = lazy(() => import('./AssetMarkdown'))

export function assetName(a: Asset) {
  return a.mime === 'text/markdown' && !/\.(md|markdown)$/i.test(a.name) ? a.name + '.md' : a.name
}
export function assetSize(size: number) {
  if (size < 1024) return size + ' B'
  if (size < 1048576) return (size / 1024).toFixed(1) + ' KB'
  return (size / 1048576).toFixed(1) + ' MB'
}

type Loaded = { bytes: Uint8Array; version: number; text: string }
type Draft = { text: string; version: number }
const drafts = new Map<string, Draft>()
let closing = false
function warnOnExit(e: BeforeUnloadEvent) {
  e.preventDefault()
  e.returnValue = true
  // 浏览器标签页由浏览器管理。桌面端先拦截关闭，再由应用确认。
  if (window.api.browser || closing) return
  closing = true
  void ask({
    title: '放弃未保存的修改？',
    message: '文档还有未保存的修改，退出后将无法恢复。',
    action: '放弃并退出',
    danger: true,
  }).then((discard) => {
    closing = false
    if (!discard) return
    window.removeEventListener('beforeunload', warnOnExit)
    void window.api.close()
  })
}
function updateDraft(key: string, next?: Draft) {
  if (next) drafts.set(key, next)
  else drafts.delete(key)
  if (drafts.size) window.addEventListener('beforeunload', warnOnExit)
  else window.removeEventListener('beforeunload', warnOnExit)
}

export function hasAssetDraft(scope: string, id: string) {
  return drafts.has(scope + '/' + id)
}

export function discardAssetDrafts(scope: string, ids: string[]) {
  for (const id of ids) updateDraft(scope + '/' + id)
}

export function AssetDocument({
  asset,
  project,
  owner,
  initialEdit,
  scope,
  renderHeader,
}: {
  asset: Asset
  project: string | null
  owner: boolean
  initialEdit: boolean
  scope: string
  renderHeader?: (controls: ReactNode, state: string) => ReactNode
}) {
  const name = assetName(asset)
  const md = previewKind(name) === 'markdown'
  const key = scope + '/' + asset.id
  const [file, setFile] = useState<Loaded>()
  const [draft, setDraft] = useState(drafts.get(key))
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [retry, reload] = useState(0)
  const dirty = !!draft && owner
  const text = dirty ? draft.text : (file?.text ?? '')
  const conflict = dirty && file && draft.version !== file.version
  useEffect(() => {
    let active = true
    fail('')
    setFile(undefined)
    if (asset.available === false) return
    void (async () => {
      try {
        const result = (await window.api.workRequest({
          op: 'asset_read',
          project,
          id: asset.id,
        })) as {
          version: number
          data: string
        }
        if (!active) return
        if (!result.version || typeof result.data !== 'string')
          throw Error('没有找到文件正文，请重启客户端后重试')
        const bytes = base64ToBytes(result.data)
        setFile({
          bytes,
          version: result.version,
          text: md ? new TextDecoder().decode(bytes) : '',
        })
      } catch (e) {
        if (active) fail(String(e))
      }
    })()
    return () => {
      active = false
    }
  }, [project, asset.id, asset.available, md, retry])
  const newer = file && (asset.version ?? 0) > file.version
  function change(value: string) {
    if (!file) return
    const next = value === file.text ? undefined : { text: value, version: draft?.version ?? file.version }
    updateDraft(key, next)
    setDraft(next)
  }
  async function save() {
    if (!file || busy || !dirty || conflict || newer) return
    setBusy(true)
    fail('')
    try {
      const result = (await window.api.workRequest({
        op: 'asset_save',
        id: asset.id,
        project,
        text,
        version: file.version,
        confirm: true,
      })) as { version: number }
      if (drafts.get(key) === draft) updateDraft(key)
      setDraft(undefined)
      setFile({
        bytes: new TextEncoder().encode(text),
        text,
        version: result.version,
      })
    } catch (e) {
      fail(String(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (md && owner && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (!document.querySelector('.dialog-mask')) void save()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  function download() {
    if (!file) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([md ? text : file.bytes.slice()]))
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  async function refresh() {
    if (
      dirty &&
      !(await ask({
        title: '重新加载文档？',
        message: '当前未保存的修改将会丢失。',
        action: '重新加载',
        danger: true,
      }))
    )
      return
    updateDraft(key)
    setDraft(undefined)
    reload((n) => n + 1)
  }
  const issue =
    conflict || newer
      ? dirty
        ? '文件已更新。请下载保留草稿后重新加载。'
        : '文件已更新，请重新加载。'
      : error
  const controls = (
    <>
      {md && owner && file && (
        <button
          className="project-btn primary"
          title={project === null ? '保存到本机 (Ctrl+S)' : '保存到本机，后台同步 (Ctrl+S)'}
          onClick={save}
          disabled={!dirty || busy || !!conflict || !!newer}
        >
          <Save size={15} />
          {busy ? '保存中…' : '保存'}
        </button>
      )}
      {file && (
        <button className="project-btn icon-only" title="下载文件" aria-label="下载文件" onClick={download}>
          <Download size={17} />
        </button>
      )}
    </>
  )
  const state = dirty ? '未保存' : !md || !owner ? '只读' : file ? '已保存' : ''
  return (
    <div className="asset-document">
      {renderHeader ? renderHeader(controls, state) : (
        <header>
          <FileTypeIcon path={name} size={25} />
          <div className="asset-title">
            <strong title={name}>{name}</strong>
            <small>
              {projectDate(asset.updatedAt)}
              {file && ' · ' + assetSize(file.bytes.length)}
              {dirty ? ' · 未保存' : !md || !owner ? ' · 只读' : ''}
            </small>
          </div>
          {controls}
        </header>
      )}
      {issue && (
        <div role="alert" className="asset-alert">
          <FileQuestion size={18} />
          {issue}
          <button className="project-btn" onClick={refresh}>
            <RefreshCw size={14} />
            重新加载
          </button>
        </div>
      )}
      <div className="asset-canvas">
        {!file && issue ? null : asset.available === false ? (
          <div className="preview-status" role="status">
            文件尚未同步到本机，下载完成后会自动打开
          </div>
        ) : !md ? (
          <DocumentPreview path={name} data={file?.bytes} />
        ) : file ? (
          <Suspense fallback={<div className="preview-status">正在加载文档…</div>}>
            <div className="asset-writing" inert={busy}>
              <AssetMarkdown text={text} editable={owner} onChange={change} autoFocus={initialEdit} />
            </div>
          </Suspense>
        ) : (
          <div className="preview-status" role="status">
            正在读取文件…
          </div>
        )}
      </div>
    </div>
  )
}
