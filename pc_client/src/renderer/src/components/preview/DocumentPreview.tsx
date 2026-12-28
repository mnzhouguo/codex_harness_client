import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { extensionOf, mediaTypes, previewKind, type PreviewKind } from '@shared/filePreviewKind'
import './preview.css'

const loadWord = () => import('./DocxPreview')
const DocxPreview = lazy(loadWord)
const PdfPreview = lazy(() => import('./PdfPreview').then((module) => ({ default: module.PdfPreview })))
const OfficePreview = lazy(() =>
  import('./OfficePreview').then((module) => ({
    default: module.OfficePreview,
  })),
)

export function preloadWordPreview() {
  void loadWord().catch(() => {})
}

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

export function DocumentPreview({ path, data }: { path: string; data?: Uint8Array }) {
  const kind = previewKind(path)
  useEffect(() => {
    if (!data && kind === 'docx') preloadWordPreview()
  }, [kind, data])
  if (!data)
    return (
      <div className="preview-status" role="status">
        正在读取文件…
      </div>
    )
  if (data[0] === 0xd0 && data[1] === 0xcf && (kind === 'docx' || kind === 'pptx')) {
    return (
      <div className="preview-status" role="status">
        旧版或加密的 Office 文件暂不支持预览。请另存为未加密的 {kind === 'docx' ? 'DOCX' : 'PPTX'} 后查看。
      </div>
    )
  }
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
        ) : kind === 'image' || kind === 'video' || kind === 'audio' ? (
          <MediaPreview kind={kind} data={data} path={path} />
        ) : (
          <div className="preview-status">暂不支持预览这种文件。</div>
        )}
      </Suspense>
    </PreviewBoundary>
  )
}
