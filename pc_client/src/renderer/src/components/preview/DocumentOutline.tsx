import { ListTree, PanelLeftClose, PanelRightClose } from 'lucide-react'
import { createPortal } from 'react-dom'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import './outline.css'

// 文件工作区复用预览器的目录，其他入口仍内嵌目录。
export const OutlineHost = createContext<{element:HTMLElement|null; visible:boolean; follow:()=>void} | null>(null)

export type OutlineItem = { label: string; depth?: number; number?: number }

export function pageList(count: number) {
  return Array.from({ length: count }, (_, i) => ({ label: '第 ' + (i + 1) + ' 页' }))
}
export function DocumentOutline({
  title,
  side = 'right',
  virtualize = false,
  emptyLabel,
  items,
  current,
  onSelect,
  children,
}: {
  title: string
  side?: 'left' | 'right'
  virtualize?: boolean
  emptyLabel?: string
  items: OutlineItem[]
  current: number
  onSelect: (index: number) => void
  children: ReactNode
}) {
  const host = useContext(OutlineHost)
  const embedded = !!host
  const Close = side === 'left' ? PanelLeftClose : PanelRightClose
  const frame = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(true)
  useEffect(() => {
    if (embedded || !window.ResizeObserver) return
    const el = frame.current!
    let compact = false
    const observer = new ResizeObserver(() => {
      const narrow = el.clientWidth < 650
      if (compact !== narrow) setOpen(!narrow)
      compact = narrow
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [embedded])
  const list = useRef<HTMLDivElement>(null)
  // 长目录只保留视口附近的条目，避免一次创建数千个按钮。
  const virtual = virtualize && items.length > 200
  const height = 37
  const [start, setStart] = useState(0)
  const first = virtual ? Math.min(start, items.length - 1) : 0
  const end = virtual ? first + Math.ceil(window.innerHeight / height) + 24 : items.length
  useLayoutEffect(() => {
    const root = list.current
    if (root && virtual) {
      const top = Math.max(current, 0) * height
      if (top < root.scrollTop || top + height > root.scrollTop + root.clientHeight)
        root.scrollTop = top - root.clientHeight / 2
      setStart(Math.max(0, Math.floor(root.scrollTop / height) - 12))
      return
    }
    const row = root?.querySelector<HTMLElement>('[aria-current]')
    if (!root || !row) return
    if (
      row.offsetTop < root.scrollTop ||
      row.offsetTop + row.offsetHeight > root.scrollTop + root.clientHeight
    )
      root.scrollTop = row.offsetTop - root.clientHeight / 2
  }, [current, open, virtual, host?.element, host?.visible])
  const outline = (items.length > 0 || emptyLabel) && (
    <nav aria-label="文档目录" className="document-outline" data-open={open}>
      {!embedded && <button
        className="outline-toggle"
        aria-expanded={open}
        title={open ? '收起目录' : '展开目录'}
        aria-label={open ? '收起目录' : '展开目录'}
        onClick={() => setOpen(!open)}
      >
        <ListTree size={16} />
        {open && (
          <>
            <strong>{title}</strong>
            <span>{items.length}</span>
            <Close size={15} />
          </>
        )}
      </button>}
      {open && (
        <div
          className="outline-items"
          ref={list}
          data-virtual={virtual}
          onScroll={
            virtual
              ? (e) => setStart(Math.max(0, Math.floor(e.currentTarget.scrollTop / height) - 12))
              : undefined
          }
        >
          {!items.length && <p>{emptyLabel}</p>}
          {virtual && <div style={{ height: first * height }} />}
          {items.slice(first, end).map(({ label, depth = 0, number }, index) => {
            const i = first + index
            return (
              <button
                key={i}
                title={label}
                aria-current={current === i ? 'location' : undefined}
                style={{ paddingLeft: 10 + Math.min(depth, 5) * 12 }}
                onClick={() => {
                  onSelect(i)
                  host?.follow()
                  if (!embedded && frame.current && frame.current.clientWidth < 650) setOpen(false)
                }}
              >
                {number != null && <small>{number}</small>}
                <span>{label}</span>
              </button>
            )
          })}
          {virtual && <div style={{ height: Math.max(0, items.length - end) * height }} />}
        </div>
      )}
    </nav>
  )
  return (
    <div ref={frame} className="outline-frame" data-side={side}>
      <div className="outline-content">{children}</div>
      {host ? host.element && createPortal(outline,host.element) : outline}
    </div>
  )
}
