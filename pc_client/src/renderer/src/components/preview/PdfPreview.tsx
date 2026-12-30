import { ReadingContext } from './reading'
import { useContext, useLayoutEffect, useEffect, useRef, useState } from 'react'
import { Document, Page, pdfjs, type DocumentProps } from 'react-pdf'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&url'
import { DocumentOutline, pageList } from './DocumentOutline'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl
const options = {
  cMapUrl: new URL('pdfjs/cmaps/', document.baseURI).toString(),
  cMapPacked: true,
  standardFontDataUrl: new URL('pdfjs/standard_fonts/', document.baseURI).toString(),
  wasmUrl: new URL('pdfjs/wasm/', document.baseURI).toString(),
}

type Pdf = Parameters<NonNullable<DocumentProps['onLoadSuccess']>>[0]
type Bookmark = { label: string; depth: number; page: number; offset: number }

async function bookmarks(pdf: Pdf) {
  const outline = await pdf.getOutline()
  const entries: Bookmark[] = []
  async function visit(nodes: typeof outline, depth: number) {
    for (const item of nodes ?? []) {
      try {
        const dest = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest
        if (Array.isArray(dest)) {
          const page = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0])
          if (page >= 0 && page < pdf.numPages) {
            const top = dest[1]?.name === 'XYZ' ? dest[3] : dest[2]
            let offset = 0
            if (typeof top === 'number' && ['XYZ', 'FitH', 'FitBH'].includes(dest[1]?.name)) {
              const view = (await pdf.getPage(page + 1)).getViewport({ scale: 1 })
              offset = Math.max(0, Math.min(1, view.convertToViewportPoint(0, top)[1] / view.height))
            }
            entries.push({ label: item.title.trim() || '第 ' + (page + 1) + ' 页', page, depth, offset })
          }
        }
      } catch {
        /* A broken destination must not hide the remaining chapters. */
      }
      await visit(item.items, depth + 1)
    }
  }
  await visit(outline, 0)
  return entries
}

function PdfPage({ number, width }: { number: number; width: number }) {
  const element = useRef<HTMLDivElement>(null)
  return (
    <Page
      inputRef={element}
      pageNumber={number}
      width={width}
      onLoadSuccess={(page) => {
        // 目录收放时画布会重建，需要保留页面高度，避免阅读位置跳回首页。
        const view = page.getViewport({ scale: 1 })
        if (element.current) element.current.style.aspectRatio = String(view.width / view.height)
      }}
    />
  )
}

export function PdfPreview({ data }: { data: Uint8Array }) {
  const { target, locate } = useContext(ReadingContext)
  const container = useRef<HTMLDivElement>(null)
  const [pdf, setPdf] = useState<Pdf>()
  const [outline, setOutline] = useState<Bookmark[]>([])
  const [current, select] = useState(0)
  const [width, setWidth] = useState(600)
  const [file, setFile] = useState<{ data: Uint8Array } | null>(null)
  useEffect(() => {
    setFile({ data: data.slice() })
    setPdf(undefined)
    setOutline([])
    select(0)
  }, [data])
  useEffect(() => {
    if (!pdf) return
    let active = true
    void bookmarks(pdf)
      .then((items) => {
        if (active) setOutline(items)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [pdf])
  useEffect(() => {
    const el = container.current!
    const sync = () => setWidth(Math.max(240, el.clientWidth - 32))
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const pages = pageList(pdf?.numPages ?? 0)
  function syncPage() {
    const root = container.current!
    const top = root.getBoundingClientRect().top + Math.min(120, root.clientHeight / 3)
    const nodes = root.querySelectorAll<HTMLElement>('[data-page-number]')
    // 首屏加载时各页还只有占位高度，不能用它们推算当前页。
    const visible = root.scrollTop <= 16 ? nodes[0] : Array.from(nodes).find((page) => page.getBoundingClientRect().bottom > top)
    if (!visible) return
    const number = Number(visible.dataset.pageNumber)
    locate({ anchor: 'page=' + number })
    if (!outline.length) select(number - 1)
  }
  useLayoutEffect(() => {
    if (!pdf) return
    const number = Number(/^page=(\d+)$/i.exec(target?.anchor ?? '')?.[1]) || 1
    const root = container.current!
    const page = root.querySelector<HTMLElement>('[data-page-number="' + number + '"]')
    if (!page) return
    const align = () => {
      root.scrollTop += page.getBoundingClientRect().top - root.getBoundingClientRect().top - 12
      syncPage()
    }
    align()
    if (number <= 1) return
    const observer = new ResizeObserver(align)
    observer.observe(root.querySelector('.react-pdf__Document') ?? page)
    const stop = () => observer.disconnect()
    root.addEventListener('wheel', stop)
    root.addEventListener('pointerdown', stop)
    return () => {
      stop()
      root.removeEventListener('wheel', stop)
      root.removeEventListener('pointerdown', stop)
    }
  }, [target, pdf])
  function jump(i: number) {
    const root = container.current!
    const mark = outline[i]
    const page = root.querySelector<HTMLElement>('[data-page-number="' + ((mark?.page ?? i) + 1) + '"]')
    if (!page) return
    root.scrollTop +=
      page.getBoundingClientRect().top -
      root.getBoundingClientRect().top +
      page.clientHeight * (mark?.offset || 0) -
      12
    select(i)
  }
  return (
    <DocumentOutline
      title={outline.length ? '目录' : '页码目录'}
      items={outline.length ? outline : pages}
      current={current}
      onSelect={jump}
    >
      <div className="pdf-preview" ref={container} onScroll={syncPage}>
        {file && (
          <Document
            file={file}
            options={options}
            suspense={false}
            onLoadSuccess={setPdf}
            loading={<div className="preview-status">正在加载 PDF…</div>}
            error={<div className="preview-status">无法预览这个 PDF 文件</div>}
          >
            {pages.map((_, i) => (
              <PdfPage key={i} number={i + 1} width={width} />
            ))}
          </Document>
        )}
      </div>
    </DocumentOutline>
  )
}
