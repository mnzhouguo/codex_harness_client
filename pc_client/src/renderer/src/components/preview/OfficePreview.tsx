import { ReadingContext } from './reading'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { XlsxViewer, useXlsxViewerController } from '@extend-ai/react-xlsx'
import { ReactPptxViewer, type ParsedPresentation, type PptxViewerController } from '@extend-ai/react-pptx'
import '@extend-ai/react-pptx/styles.css'
import { DocumentOutline, type OutlineItem } from './DocumentOutline'

function Workbook({ file, name }: { file: ArrayBuffer; name: string }) {
  const {target,locate,storage} = useContext(ReadingContext)
  const restored = useRef(false)
  const controller = useXlsxViewerController({ file, fileName: name, readOnly: true, locale: 'zh-CN' })
  const sheets = controller.sheets.flatMap((sheet, index) =>
    sheet.visibility && sheet.visibility !== 'visible' ? [] : [{ label: sheet.name, index }],
  )
  useEffect(()=>{
    if (!storage || !sheets.length) return
    if (!restored.current) {
      restored.current = true
      const index = Number(/^sheet=(\d+)$/.exec(target?.anchor ?? '')?.[1])
      if (index!==controller.activeSheetIndex && sheets.some(s=>s.index===index)) {
        controller.setActiveSheetIndex(index)
        return
      }
    }
    locate({anchor:'sheet='+controller.activeSheetIndex})
  },[storage,sheets.length,controller.activeSheetIndex,target,locate])
  return (
    <DocumentOutline
      title="工作表目录"
      items={sheets}
      current={sheets.findIndex((s) => s.index === controller.activeSheetIndex)}
      onSelect={(i) => controller.setActiveSheetIndex(sheets[i].index)}
    >
      <div className="office-preview xlsx-preview">
        <XlsxViewer
          controller={controller}
          height="100%"
          readOnly
          locale="zh-CN"
          loadingState={<div className="preview-status">正在加载表格…</div>}
          errorState={(error) => <div className="preview-status">无法预览这个表格：{error.message}</div>}
        />
      </div>
    </DocumentOutline>
  )
}
function slideTitles(presentation: ParsedPresentation) {
  return presentation.document.slides.map((slide, i) => {
    const lines = slide.nodes.flatMap((node) =>
      node.type === 'shape'
        ? (node.paragraphs ?? []).map((p) => ({
            title: p.runs
              .map((run) => run.text)
              .join('')
              .trim(),
            size: Math.max(0, ...p.runs.map((run) => run.fontSizePt ?? 0)),
          }))
        : [],
    )
    const title = lines.filter((line) => line.title).sort((a, b) => b.size - a.size)[0]?.title
    return { number: i + 1, label: title || slide.name || '第 ' + (i + 1) + ' 张幻灯片' }
  })
}
function Presentation({ file }: { file: ArrayBuffer }) {
  const { target, locate, storage } = useContext(ReadingContext)
  const viewer = useRef<PptxViewerController>(null)
  const [items, setItems] = useState<OutlineItem[]>([])
  const first = Number(/^slide=(\d+)$/i.exec(target?.anchor ?? '')?.[1]) || 1
  const [current, select] = useState(first - 1)
  useEffect(() => {
    if (items.length) void viewer.current?.goToSlide(first <= items.length ? first - 1 : 0)
  }, [first, target, items.length])
  useEffect(() => {
    if (items[current]) locate({ anchor: 'slide=' + (current + 1), excerpt: items[current].label })
  }, [current, items, locate])
  return (
    <DocumentOutline
      title="幻灯片目录"
      items={items}
      current={current}
      onSelect={(i) => void viewer.current?.goToSlide(i)}
    >
      <div className="office-preview pptx-preview">
        <ReactPptxViewer
          ref={viewer}
          mode={target && !storage ? 'slide' : undefined}
          initialSlide={first - 1}
          source={file}
          height="100%"
          defaultZoom="fit-width"
          showToolbar
          showThumbnails={false}
          onLoad={(p) => setItems(slideTitles(p))}
          onSlideChange={select}
          renderLoading={() => <div className="preview-status">正在加载演示文稿…</div>}
          renderError={(error) => <div className="preview-status">无法预览这个演示文稿：{error.message}</div>}
        />
      </div>
    </DocumentOutline>
  )
}

export function OfficePreview({
  kind,
  data,
  name,
}: {
  kind: 'xlsx' | 'pptx'
  data: Uint8Array
  name: string
}) {
  const file = useMemo(() => data.slice().buffer, [data])
  return kind === 'xlsx' ? <Workbook file={file} name={name} /> : <Presentation file={file} />
}
