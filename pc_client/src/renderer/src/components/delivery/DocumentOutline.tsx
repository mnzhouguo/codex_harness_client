import { ListTree, PanelLeftClose, PanelRightClose } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import './outline.css'

export type OutlineItem = { label: string; depth?: number; number?: number }

export function pageList(count: number) {
  return Array.from({ length: count }, (_, i) => ({ label: '第 ' + (i + 1) + ' 页' }))
}
export function DocumentOutline({
  title,
  side = 'right',
  emptyLabel,
  items,
  current,
  onSelect,
  children,
}: {
  title: string
  side?: 'left' | 'right'
  emptyLabel?: string
  items: OutlineItem[]
  current: number
  onSelect: (index: number) => void
  children: ReactNode
}) {
  const Close = side === 'left' ? PanelLeftClose : PanelRightClose
  const frame = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(true)
  useEffect(() => {
    const el = frame.current!
    let compact = false
    const observer = new ResizeObserver(() => {
      const narrow = el.clientWidth < 650
      if (compact !== narrow) setOpen(!narrow)
      compact = narrow
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = list.current
    const row = root?.querySelector<HTMLElement>('[aria-current]')
    if (!root || !row) return
    if (
      row.offsetTop < root.scrollTop ||
      row.offsetTop + row.offsetHeight > root.scrollTop + root.clientHeight
    )
      root.scrollTop = row.offsetTop - root.clientHeight / 2
  }, [current, open])
  return (
    <div ref={frame} className="outline-frame" data-side={side}>
      <div className="outline-content">{children}</div>
      {(items.length > 0 || emptyLabel) && (
        <nav aria-label="文档目录" className="document-outline" data-open={open}>
          <button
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
          </button>
          {open && (
            <div className="outline-items" ref={list}>
              {!items.length && <p>{emptyLabel}</p>}
              {items.map(({ label, depth = 0, number }, i) => (
                <button
                  key={i}
                  title={label}
                  aria-current={current === i ? 'location' : undefined}
                  style={{ paddingLeft: 10 + Math.min(depth, 5) * 12 }}
                  onClick={() => {
                    onSelect(i)
                    if (frame.current && frame.current.clientWidth < 650) setOpen(false)
                  }}
                >
                  {number != null && <small>{number}</small>}
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}
        </nav>
      )}
    </div>
  )
}
