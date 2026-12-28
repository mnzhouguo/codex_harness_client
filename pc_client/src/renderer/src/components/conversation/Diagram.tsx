import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Download, Maximize2, Minus, Plus, Scan, Workflow, ArrowDownUp, ArrowLeftRight } from 'lucide-react'
import { AppDialog, notify } from '../AppDialog'
import { appendToDraft, CopyButton } from './ReplyTools'

type Drawing = { svg: string; width: number; height: number }

function saveImage(image: HTMLImageElement, graph: Drawing) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(3, 6144 / Math.max(graph.width, graph.height))
  canvas.width = Math.ceil(graph.width * scale)
  canvas.height = Math.ceil(graph.height * scale)
  const context = canvas.getContext('2d')!
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  canvas.toBlob((blob) => {
    if (!blob) return notify('图像导出失败，请复制源码。')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = '架构图.png'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  })
}

function Viewer({ graph, expand }: { graph: Drawing; expand?: () => void }) {
  const frame = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [fit, setFit] = useState(1)
  const [zoom, setZoom] = useState<number | 'fit'>()
  const [loaded, setLoaded] = useState(false)
  // Keep inline labels legible. The expanded view starts with the entire diagram.
  const scale = zoom === 'fit' ? fit : zoom ?? (expand ? Math.max(fit, 0.85) : fit)
  const previous = useRef(scale)
  useLayoutEffect(() => {
    const el = frame.current!
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setFit(Math.min(1.35, width / graph.width, height / graph.height))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [graph])
  useLayoutEffect(() => {
    const el = frame.current!
    const ratio = scale / previous.current
    el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * ratio - el.clientWidth / 2
    el.scrollTop = (el.scrollTop + el.clientHeight / 2) * ratio - el.clientHeight / 2
    previous.current = scale
  }, [scale])
  return (
    <div className="diagram-viewer">
      <div
        className="diagram-frame"
        ref={frame}
        style={{ height: expand ? graph.height + 54 : undefined }}
        onDoubleClick={expand}
        onPointerDown={(e) => {
          if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.scrollBy(-e.movementX, -e.movementY)
          }
        }}
      >
        <img
          ref={image}
          alt="Mermaid 图示"
          draggable={false}
          src={graph.svg}
          onLoad={() => setLoaded(true)}
          style={{ width: graph.width * scale, height: graph.height * scale }}
        />
      </div>
      <div className="widget-bar diagram-controls">
        <div>
          <button
            type="button"
            title="缩小"
            disabled={scale <= Math.min(fit, 0.4)}
            onClick={() => setZoom(Math.max(Math.min(fit, 0.4), scale / 1.4))}
          >
            <Minus size={15} />
          </button>
          <button type="button" title="查看原始大小" onClick={() => setZoom(1)}>
            <span>{Math.round(scale * 100)}%</span>
          </button>
          <button
            type="button"
            title="放大"
            disabled={scale >= 4}
            onClick={() => setZoom(Math.min(4, scale * 1.4))}
          >
            <Plus size={15} />
          </button>
          <button type="button" title="适应画布" onClick={() => setZoom('fit')}>
            <Scan size={15} />
            全图
          </button>
          {scale > fit && <small>拖动平移</small>}
        </div>
        <button type="button" disabled={!loaded} onClick={() => saveImage(image.current!, graph)}>
          <Download size={15} />
          导出 PNG
        </button>
        {expand && (
          <button type="button" onClick={expand}>
            <Maximize2 size={15} />
            展开
          </button>
        )}
      </div>
    </div>
  )
}

export function Diagram({ source, streaming }: { source: string; streaming: boolean }) {
  const [rotate, setRotate] = useState(false)
  const direction = /^(\s*(?:graph|flowchart)[ \t]+)(LR|RL|TD|TB|BT)\b/i
  const layout = direction.exec(source)?.[2]
  const vertical = /^(TD|TB|BT)$/i.test(layout ?? '') !== rotate
  const oriented = rotate ? source.replace(direction, vertical ? '$1TB' : '$1LR') : source
  // Ignore a stray comma after a subgraph title for preview only.
  const preview = oriented.replace(/^([ \t]*subgraph[ \t]+[^\n]*\])[ \t]*,[ \t]*$/gm, '$1')
  const [graph, setGraph] = useState<Drawing>()
  const [error, setError] = useState('')
  const [code, setCode] = useState(false)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (streaming) return
    setGraph(undefined)
    setError('')
    if (preview.length > 50000) {
      setError('图表过大，请拆分后查看')
      return
    }
    const worker = new Worker(new URL('./diagram.worker.ts', import.meta.url), { type: 'module' })
    let url = ''
    const timer = setTimeout(() => stop('绘图超时，请拆分后查看'), 12000)
    function stop(message = '') {
      clearTimeout(timer)
      worker.terminate()
      if (message) setError(message)
    }
    worker.onerror = () => stop('绘图组件加载失败')
    worker.onmessage = ({ data }: MessageEvent<Drawing & { error?: string }>) => {
      stop(data.error)
      if (data.error) return
      // Keep model-generated markup out of the application DOM.
      url = URL.createObjectURL(new Blob([data.svg], { type: 'image/svg+xml' }))
      setGraph({ ...data, svg: url })
    }
    worker.postMessage(preview)
    return () => {
      stop()
      if (url) URL.revokeObjectURL(url)
    }
  }, [preview, streaming])
  const showCode = code || !!error
  return (
    <section className="reply-widget diagram" aria-label="Mermaid 图表">
      <div className="widget-bar">
        <div className="widget-tabs">
          <button type="button" aria-pressed={!showCode} disabled={!!error} onClick={() => setCode(false)}>
            <Workflow size={15} />
            图示
          </button>
          <button type="button" aria-pressed={showCode} onClick={() => setCode(true)}>
            源码
          </button>
        </div>
        {!showCode && layout && graph && (
          <button type="button" onClick={() => setRotate(!rotate)} title="切换布局方向">
            {vertical ? <ArrowLeftRight size={15} /> : <ArrowDownUp size={15} />}
            {vertical ? '横向布局' : '纵向布局'}
          </button>
        )}
        <span className="diagram-kind">Mermaid</span>
        <CopyButton text={showCode ? source : preview} label={showCode ? '复制原始源码' : '复制图表源码'} />
      </div>
      {showCode && !error && preview !== oriented && (
        <small>预览已忽略分组标题后的多余逗号，以下为原始源码。</small>
      )}
      {error && (
        <div className="widget-bar diagram-error" role="status">
          <span>{error}</span>
          <button
            type="button"
            onClick={() =>
              appendToDraft(
                '请修复这张图，保留原有节点和关系。' + error + '\n```mermaid\n' + source + '\n```',
              )
            }
          >
            请 AI 修复
          </button>
        </div>
      )}
      {showCode ? (
        <pre>
          <code>{source}</code>
        </pre>
      ) : graph ? (
        <Viewer graph={graph} expand={() => setExpanded(true)} />
      ) : (
        <div className="diagram-loading" role="status">
          {streaming ? '正在生成图表…' : '正在绘图…'}
        </div>
      )}
      {expanded && graph && (
        <AppDialog title="图表预览" className="diagram-dialog" onClose={() => setExpanded(false)}>
          <Viewer graph={graph} />
        </AppDialog>
      )}
    </section>
  )
}
