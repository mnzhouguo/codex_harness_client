import { useScrollMemory } from './ReadingMemory'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { WordIndex } from './docxParts'
import './docx.css'
import { DocumentOutline, pageList } from './DocumentOutline'
import { ReadingContext } from './reading'
import { useContext, memo, useEffect, useState, useRef, useMemo } from 'react'
import {
  DocxEditorViewer,
  useDocxEditor,
  parseDocxForViewer,
  setWasmSource,
  revealDocxSource,
  type ParsedDocxDocument,
} from '@extend-ai/react-docx'
import wasmUrl from '@extend-ai/react-docx/docx_wasm_bg.wasm?url'

// 开发模式热更新会重新执行模块，已初始化的引擎不能再次设置地址。
if (!import.meta.hot?.data.wordReady) {
  setWasmSource(new URL(wasmUrl, document.baseURI).href)
  if (import.meta.hot) import.meta.hot.data.wordReady = true
}

type Position = { part: number; heading?: number }
type Navigation = {
  parts?: WordIndex
  position: Position
  move: (next: Position) => void
}

const WordPages = memo(function WordPages({
  document,
  parts,
  position,
  move,
}: Navigation & { document: ParsedDocxDocument }) {
  const { target, locate, storage } = useContext(ReadingContext)
  const editor = useDocxEditor({ document })
  const root = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState(0)
  useScrollMemory(root,pages>0,parts ? 'part-'+position.part : 'word')
  const outline = parts?.outline.length ? parts.outline : undefined
  const [selected, select] = useState(() =>
    outline ? (position.heading ?? outline.findIndex((h) => h.part === position.part)) : 0,
  )
  const headings = useMemo(
    () =>
      document.model.nodes.flatMap((node, block) => {
        if (node.type !== 'paragraph' || !node.blockId) return []
        const style = node.style
        const level = style?.headingLevel ?? (/^(title|标题)$/i.test(style?.styleId ?? '') ? 0 : undefined)
        if (level === undefined) return []
        const label = node.children
          .map((c) => (c.type === 'text' ? c.text : ''))
          .join('')
          .trim()
        return label ? [{ label, block, id: node.blockId, depth: level }] : []
      }),
    [document],
  )
  const minDepth = headings[0]?.depth === 0 ? 0 : 1
  const pending = useRef(0)
  useEffect(() => {
    if (outline && position.heading != null) jump(position.heading)
    return () => cancelAnimationFrame(pending.current)
  }, [])
  useEffect(() => {
    if (storage || !target?.anchor) return
    const index = (outline ?? headings).findIndex((h) => h.label === target.anchor)
    if (index >= 0) jump(index)
    else if (!parts && pages && /^page=\d+$/.test(target.anchor)) {
      const page = Number(target.anchor.slice(5)) - 1
      if (page >= 0 && page < pages) jump(page, true)
    }
  }, [target, pages])
  function trackHeading() {
    const el = root.current
    if (!storage || !el) return
    const top = el.getBoundingClientRect().top + 48
    const byPage = !outline && !headings.length
    const selector = byPage ? '[data-docx-page-index]' : '[data-docx-source-id]'
    // 只检查已渲染的虚拟页，按视口顶部的正文块定位当前章节。
    const node = Array.from(el.querySelectorAll<HTMLElement>(selector)).find(n => n.getBoundingClientRect().bottom > top)
    if (!node) return
    if (byPage) return select(Number(node.dataset.docxPageIndex))
    const block = document.model.nodes.findIndex(n => n.blockId === node.dataset.docxSourceId)
    if (block < 0) return
    const entries = outline ?? headings
    for (let i = entries.length - 1; i >= 0; i--) {
      if (outline && outline[i].part !== position.part) continue
      if (entries[i].block <= block) return select(i)
    }
  }
  function jump(i: number, byPage = false) {
    const el = root.current!
    cancelAnimationFrame(pending.current)
    const item = outline?.[i]
    if (item && item.part !== position.part) return move({ part: item.part, heading: i })
    const blockId = item && document.model.nodes[item.block]?.blockId
    const heading = byPage ? undefined : item
      ? (headings.find((h) => h.id === blockId && h.label === item.label) ??
        headings.find((h) => h.label === item.label))
      : headings[i]
    if (!storage) locate({ anchor: heading?.label ?? item?.label ?? 'page=' + (i + 1) })
    if (item && !heading) {
      el.scrollTop = 0
      select(i)
      return
    }
    const selector = heading
      ? '[data-docx-source-id="' + CSS.escape(heading.id) + '"]'
      : '[data-docx-page-index="' + i + '"]'
    // 远处的虚拟页要先进入渲染范围，才能按标题的实际位置对齐。
    if (!el.querySelector(selector)) {
      if (heading) revealDocxSource(el, heading.id)
      else el.scrollTop = (el.scrollHeight * i) / pages
    }
    let frames = 0
    function align() {
      const target = el.querySelector(selector)
      if (target) el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - 32
      if (++frames < (target ? 3 : 30)) pending.current = requestAnimationFrame(align)
    }
    align()
    select(i)
  }
  return (
    <DocumentOutline
      virtualize
      title={outline || headings.length ? '目录' : '页码目录'}
      current={selected}
      items={
        outline ??
        (headings.length
          ? headings.map((h) => ({ ...h, depth: Math.max(0, h.depth - minDepth) }))
          : pageList(pages))
      }
      onSelect={jump}
    >
      <div ref={root} className="office-preview docx-preview" onScroll={trackHeading}>
        <DocxEditorViewer
          onPageCountChange={setPages}
          editor={editor}
          mode="read-only"
          defaultZoom="fit-width"
          pageVirtualization={{ overscan: 1 }}
          deferInitialPaginationPaint={false}
          loadingState={<div className="preview-status">正在排版 Word 文档…</div>}
        />
      </div>
    </DocumentOutline>
  )
})

type FileProps = { data: Uint8Array; name: string }

function WordReader({ data, name, parts, position, move }: FileProps & Navigation) {
  const [document, setDocument] = useState<ParsedDocxDocument>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let parsed: ParsedDocxDocument | undefined
    queueMicrotask(async () => {
      if (signal.aborted) return
      try {
        const result = await parseDocxForViewer(data, {
          fileName: name,
          signal,
          useWorker: true,
          loadEmbeddedFonts: true,
        })
        if (signal.aborted) return result.dispose()
        parsed = result
        setDocument(result)
      } catch (reason) {
        if (!signal.aborted) setError(reason instanceof Error ? reason.message : String(reason))
      }
    })
    return () => {
      controller.abort()
      parsed?.dispose()
    }
  }, [data, name])
  if (error)
    return (
      <div role="alert" className="preview-status">
        无法预览这个文档：{error}
      </div>
    )
  if (!document)
    return (
      <div className="preview-status" role="status">
        正在排版 Word 文档…
      </div>
    )
  return <WordPages document={document} parts={parts} position={position} move={move} />
}

export default function DocxPreview({ data, name }: FileProps) {
  const {storage,target,locate} = useContext(ReadingContext)
  const [parts, setParts] = useState<WordIndex | null>()
  const [position, move] = useState<Position>({ part: 0 })
  const [loaded, setLoaded] = useState<{ part: number; bytes: Uint8Array }>()
  const [full, setFull] = useState(false)
  const worker = useRef<Worker | null>(null)
  const { part } = position

  useEffect(() => {
    setLoaded(undefined)
    setParts(undefined)
    move({ part: 0 })
    setFull(false)
    if (data[0] !== 0x50 || data[1] !== 0x4b) {
      setParts(null)
      return
    }
    let indexer: Worker
    try {
      indexer = new Worker(new URL('./docxParts.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      setParts(null)
      return
    }
    worker.current = indexer
    const stop = () => {
      worker.current = null
      indexer.terminate()
    }
    function fallback() {
      stop()
      setParts(null)
    }
    indexer.onerror = fallback
    indexer.onmessage = ({ data: result }) => {
      if (worker.current !== indexer) return
      if (!result) fallback()
      else if (result.bytes) setLoaded(result)
      else {
        const saved = Number(/^part=(\d+)$/.exec(target?.anchor ?? '')?.[1])
        if (storage && saved>0 && saved<result.count) move({part:saved})
        setParts(result)
      }
    }
    queueMicrotask(() => {
      if (worker.current === indexer) indexer.postMessage(data)
    })
    return stop
  }, [data])
  useEffect(() => {
    if (!parts) return
    worker.current?.postMessage(part)
    if (storage) locate({anchor:'part='+part})
  }, [parts, part, storage, locate])

  const bytes = full || parts === null ? data : loaded?.part === part ? loaded.bytes : undefined

  return (
    <div className="word-reader">
      {parts && (
        <div className="word-controls">
          {!full && (
            <>
              <button
                className="project-btn icon-only"
                aria-label="上一组"
                disabled={!part}
                onClick={() => move({ part: part - 1 })}
              >
                <ChevronLeft size={16} />
              </button>
              <select
                aria-label="跳转到分组"
                value={part}
                onChange={(e) => move({ part: Number(e.target.value) })}
              >
                {Array.from({ length: parts.count }, (_, i) => (
                  <option key={i} value={i}>
                    第 {i + 1} / {parts.count} 组
                  </option>
                ))}
              </select>
              <button
                className="project-btn icon-only"
                aria-label="下一组"
                disabled={part === parts.count - 1}
                onClick={() => move({ part: part + 1 })}
              >
                <ChevronRight size={16} />
              </button>
            </>
          )}
          <button
            className="project-btn ghost"
            title="分组预览的页码和编号可能与原文不同，整篇排版需要更长时间"
            onClick={() => setFull(!full)}
          >
            {full ? '返回分组预览' : '整篇排版'}
          </button>
        </div>
      )}
      <div className="word-content">
        {bytes ? (
          <WordReader
            key={full || !parts ? 'full' : part}
            data={bytes}
            name={name}
            parts={full ? undefined : (parts ?? undefined)}
            position={position}
            move={move}
          />
        ) : (
          <div role="status" className="preview-status">
            {parts ? '正在加载第 ' + (part + 1) + ' 组…' : '正在读取 Word 文档…'}
          </div>
        )}
      </div>
    </div>
  )
}
