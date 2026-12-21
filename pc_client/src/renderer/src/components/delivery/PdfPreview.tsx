import { useEffect, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&url'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const options = {
  cMapUrl: new URL('pdfjs/cmaps/', document.baseURI).toString(),
  cMapPacked: true,
  standardFontDataUrl: new URL('pdfjs/standard_fonts/', document.baseURI).toString(),
  wasmUrl: new URL('pdfjs/wasm/', document.baseURI).toString(),
}

export function PdfPreview({ data }: { data: Uint8Array }) {
  const container = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState(0)
  const [width, setWidth] = useState(600)
  const [file, setFile] = useState<{ data: Uint8Array } | null>(null)

  useEffect(() => {
    setFile({ data: data.slice() })
    setPages(0)
  }, [data])

  useEffect(() => {
    const el = container.current
    if (!el) return
    const sync = () => setWidth(Math.max(240, el.clientWidth - 32))
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="pdf-preview" ref={container}>
      {file && (
        <Document
          file={file}
          options={options}
          suspense={false}
          onLoadSuccess={({ numPages }) => setPages(numPages)}
          loading={<div className="preview-status">正在加载 PDF…</div>}
          error={<div className="preview-status">无法预览这个 PDF 文件</div>}
        >
          {Array.from({ length: pages }, (_, index) => (
            <Page key={index + 1} pageNumber={index + 1} width={width} />
          ))}
        </Document>
      )}
    </div>
  )
}
