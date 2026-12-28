import { useAppStore } from '../../stores/app_store'
import { useContext, useEffect, useState } from 'react'
import { DocumentPreview } from '../preview/DocumentPreview'
import { MarkdownReader, StaticHtml } from './TextDocument'
import { JsonViewer } from '../conversation/JsonViewer'
import { ReadingContext } from '../preview/reading'
import { SourceEditor } from './SourceEditor'
import { CodePreview } from './CodePreview'
import { base64ToBytes, isBinaryPreview, previewKind } from '@shared/filePreviewKind'

function BinaryPreview({ path }: { path: string }) {
  const activeId = useAppStore((s) => s.activeId)
  const [file, setState] = useState<{ data?: Uint8Array; error?: string }>({})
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
  if (file.error) return <div className="preview-status">{file.error}</div>
  return <DocumentPreview path={path} data={file.data} />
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
  const { target } = useContext(ReadingContext)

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
    return <BinaryPreview key={JSON.stringify([activeId, path])} path={path} />
  }

  if (editing) return <SourceEditor value={draft} onChange={onDraft} />

  if (kind === 'markdown') return <MarkdownReader text={text} />
  if (kind === 'html') return <StaticHtml path={path} text={text} />
  if (/\.json$/i.test(path) && !/^L\d+(-L\d+)?$/.test(target?.anchor ?? '')) return <JsonViewer reader source={text} />
  if (kind === 'code') return <CodePreview path={path} value={text} />
  if (kind === 'text' || kind === 'unsupported')
    return <pre className="plain-preview">{text || '（空文件）'}</pre>
  return null
}

export function previewIsEditable(path: string): boolean {
  const kind = previewKind(path)
  return !isBinaryPreview(kind) && kind !== 'archive'
}
