import { useEffect, useRef, useState } from 'react'
import { Quote } from 'lucide-react'
import { previewKind } from '@shared/filePreviewKind'
import { useAppStore } from '../../stores/app_store'
import { CopyButton } from '../conversation/ReplyTools'
import { formatQuote, locationLabel, ReadingContext, type Position } from '../preview/reading'
import { FilePreview, previewIsEditable } from './FilePreview'
import { CodePreview } from './CodePreview'
import './reader.css'

export function Reader({ path, text, snippet, onQuote }: {
  path: string; text: string; snippet?: string; onQuote: () => void
}) {
  const target = useAppStore((s) => s.reading?.path === path ? s.reading : undefined)
  const [position, locate] = useState<Position>({})
  const [selection, select] = useState<Position>({})
  const content = useRef<HTMLDivElement>(null)
  const kind = previewKind(path)
  const preview = kind === 'markdown' || kind === 'html'
  const line = /^L\d+(-L\d+)?$/.test(target?.anchor ?? '')
  const [mode, setMode] = useState<{ target: typeof target; source: boolean }>()
  const source = mode && mode.target === target ? mode.source : line
  function showSource(source: boolean) {
    setMode({ target, source })
    locate({})
  }
  const code = preview && source
  const canCopy = !/\.json$/i.test(path) && previewIsEditable(path) && !text.includes('\0')
  const anchor = selection.anchor || position.anchor
  const excerpt = selection.excerpt || position.excerpt
  const label = locationLabel(anchor)
  const action = !selection.excerpt && kind === 'pptx' && label
    ? '引用本页'
    : excerpt ? '引用选中内容' : '引用到对话'
  useEffect(() => {
    const listener = () => {
      const range = window.getSelection()
      const inside = range && content.current?.contains(range.anchorNode) && content.current.contains(range.focusNode)
      if (!inside || range.isCollapsed) {
        select((prev) => prev.excerpt ? {} : prev)
        return
      }
      const start = range.getRangeAt(0).startContainer
      const element = start instanceof Element ? start : start.parentElement
      const page = element?.closest<HTMLElement>('[data-page-number]')?.dataset.pageNumber
      const headings = element?.closest('.markdown-reader')?.querySelectorAll('h1,h2,h3,h4,h5,h6')
      const section = headings && Array.from(headings).reverse().find((h) =>
        h.contains(start) || h.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING)
      select({ excerpt: range.toString().trim(), anchor: page ? 'page=' + page : section?.textContent ?? undefined })
    }
    document.addEventListener('selectionchange', listener)
    return () => document.removeEventListener('selectionchange', listener)
  }, [])

  function quote() {
    const { activeId, drafts, editDraft } = useAppStore.getState()
    if (!activeId) return
    const ref = formatQuote(path, { anchor, excerpt }, snippet)
    const quotes = drafts[activeId]?.quotes ?? []
    editDraft(activeId, { quotes: [...new Set([...quotes, ref])], error: '' })
    onQuote()
    document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
  }

  return (
    <div className="reader">
      <div className="reading-tools">
        {preview && (
          <div className="widget-tabs">
            <button aria-pressed={!code} onClick={() => showSource(false)}>预览</button>
            <button aria-pressed={code} onClick={() => showSource(true)}>源码</button>
          </div>
        )}
        <span title={label}>{label || (kind === 'html' && !code ? '静态预览' : '')}</span>
        {canCopy && <CopyButton label="复制原文" text={text} />}
        <button
          className="quote-button"
          aria-label={action}
          onMouseDown={(e) => e.preventDefault()}
          onClick={quote}
          title={excerpt || '将来源加入输入框，发送前可移除'}
        >
          <Quote size={14} />{action}
        </button>
      </div>
      <div className="reading-body" ref={content}>
        <ReadingContext.Provider value={{ target, locate }}>
          {code ? <CodePreview path={path} value={text} /> :
            <FilePreview path={path} text={text} editing={false} draft="" onDraft={() => {}} />}
        </ReadingContext.Provider>
      </div>
    </div>
  )
}
