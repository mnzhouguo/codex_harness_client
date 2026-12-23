import { useAppStore } from '../../stores/app_store'
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { MarkdownBody } from '../conversation/MarkdownBody'
import { SourceEditor } from './SourceEditor'
import { CodePreview } from './CodePreview'
import {
  base64ToBytes,
  extensionOf,
  isBinaryPreview,
  mediaTypes,
  previewKind,
  type PreviewKind,
} from '@shared/filePreviewKind'

const DocxPreview = lazy(() => import('./DocxPreview'))
const PdfPreview = lazy(() => import('./PdfPreview').then((module) => ({ default: module.PdfPreview })))
const OfficePreview = lazy(() =>
  import('./OfficePreview').then((module) => ({ default: module.OfficePreview })),
)

class PreviewBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  render() {
    if (this.state.error) return <div className="preview-status">无法预览这个文件：{this.state.error}</div>
    return this.props.children
  }
}

function useBinaryFile(path: string) {
  const activeId = useAppStore((s) => s.activeId)
  const [state, setState] = useState<{ data?: Uint8Array; error?: string }>({})
  useEffect(() => {
    let active = true
    queueMicrotask(async () => {
      if (!active) return
      try {
        const base64 = await window.api.readFile(activeId, path, 'base64')
        if (active) setState({ data: base64ToBytes(base64) })
      } catch (error) {
        if (active) setState({ error: error instanceof Error ? error.message : String(error) })
      }
    })
    return () => {
      active = false
    }
  }, [path, activeId])
  return state
}

function MediaPreview({ kind, data, path }: { kind: PreviewKind; data: Uint8Array; path: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const type = mediaTypes[extensionOf(path)] ?? 'application/octet-stream'
    const next = URL.createObjectURL(new Blob([data.slice()], { type }))
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [data, path])
  if (!url) return null
  const name = path.split(/[\\/]/).pop()
  if (kind === 'image')
    return (
      <div className="media-preview">
        <img src={url} alt={name} />
      </div>
    )
  if (kind === 'audio')
    return (
      <div className="media-preview">
        <audio src={url} controls />
      </div>
    )
  return (
    <div className="media-preview">
      <video src={url} controls />
    </div>
  )
}

function BinaryPreview({ kind, path }: { kind: PreviewKind; path: string }) {
  const file = useBinaryFile(path)
  if (file.error) return <div className="preview-status">{file.error}</div>
  if (!file.data) return <div className="preview-status">正在读取文件…</div>
  return <BinaryContent kind={kind} path={path} data={file.data} />
}

export function BinaryContent({ kind, path, data }: { kind: PreviewKind; path: string; data: Uint8Array }) {
  const name = path.split(/[\\/]/).pop() ?? path
  return (
    <PreviewBoundary key={path}>
      <Suspense fallback={<div className="preview-status">正在加载预览组件…</div>}>
        {kind === 'pdf' ? (
          <PdfPreview data={data} />
        ) : kind === 'docx' ? (
          <DocxPreview data={data} name={name} />
        ) : kind === 'xlsx' || kind === 'pptx' ? (
          <OfficePreview kind={kind} data={data} name={name} />
        ) : (
          <MediaPreview kind={kind} data={data} path={path} />
        )}
      </Suspense>
    </PreviewBoundary>
  )
}

export function FilePreview({
  path,
  text,
  editing,
  draft,
  onDraft,
}: {
  path: string
  text: string
  editing: boolean
  draft: string
  onDraft: (value: string) => void
}) {
  const activeId = useAppStore((s) => s.activeId)
  const kind = previewKind(path)

  if (kind === 'archive') {
    return (
      <div className="preview-status">
        这个文件不能在文件栏中预览。
        <button type="button" className="ghost" onClick={() => void window.api.revealFile(activeId, path)}>
          在资源管理器中显示
        </button>
      </div>
    )
  }

  if (kind === 'unsupported' && text.includes('\u0000')) {
    return (
      <div className="preview-status">
        暂不支持预览这种文件。
        <button type="button" className="ghost" onClick={() => void window.api.revealFile(activeId, path)}>
          在资源管理器中显示
        </button>
      </div>
    )
  }

  if (isBinaryPreview(kind)) {
    return <BinaryPreview key={JSON.stringify([activeId, path])} kind={kind} path={path} />
  }

  if (editing) return <SourceEditor value={draft} onChange={onDraft} />

  if (kind === 'markdown') {
    return (
      <MarkdownBody
        text={text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '') || '_空文件_'}
        cite={false}
      />
    )
  }
  if (kind === 'html') {
    return <iframe className="html-preview" title={path} sandbox="" srcDoc={text} />
  }
  if (kind === 'code') return <CodePreview path={path} value={text} />
  if (kind === 'text' || kind === 'unsupported')
    return <pre className="plain-preview">{text || '（空文件）'}</pre>
  return null
}

export function previewIsEditable(path: string): boolean {
  const kind = previewKind(path)
  return !isBinaryPreview(kind) && kind !== 'archive'
}
