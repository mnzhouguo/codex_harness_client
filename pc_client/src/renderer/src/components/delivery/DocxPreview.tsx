import { DocumentOutline, pageList } from './DocumentOutline'
import { memo, useEffect, useState, useRef, useMemo } from 'react'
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

const WordPages = memo(function WordPages({ document }: { document: ParsedDocxDocument }) {
  const editor = useDocxEditor({ document })
  const root = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState(0)
  const [selected, select] = useState(0)
  const headings = useMemo(
    () =>
      document.model.nodes.flatMap((node) => {
        if (node.type !== 'paragraph' || !node.blockId) return []
        const style = node.style
        const level = style?.headingLevel ?? (/^(title|标题)$/i.test(style?.styleId ?? '') ? 0 : undefined)
        if (level === undefined) return []
        const label = node.children
          .map((c) => (c.type === 'text' ? c.text : ''))
          .join('')
          .trim()
        return label ? [{ label, id: node.blockId, depth: level }] : []
      }),
    [document],
  )
  const minDepth = headings[0]?.depth === 0 ? 0 : 1
  const pending = useRef(0)
  useEffect(() => () => cancelAnimationFrame(pending.current), [])
  function jump(i: number) {
    const el = root.current!
    cancelAnimationFrame(pending.current)
    const heading = headings[i]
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
      title={headings.length ? '目录' : '页码目录'}
      current={selected}
      items={
        headings.length
          ? headings.map((h) => ({ ...h, depth: Math.max(0, h.depth - minDepth) }))
          : pageList(pages)
      }
      onSelect={jump}
    >
      <div ref={root} className="office-preview docx-preview">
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

export default function DocxPreview({ data, name }: { data: Uint8Array; name: string }) {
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
          loadEmbeddedFonts: 'defer',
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
  return <WordPages document={document} />
}
