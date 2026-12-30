import { Bot, ChevronRight, Folder, Hammer, Link2, Paperclip, X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Conversation } from '@shared/models/conversation'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { ConnectorPicker } from './ConnectorPicker'
import './composer-tools.css'

const sections = [
  { label: '专家', icon: Bot },
  { label: '技能', icon: Hammer },
  { label: '连接器', icon: Link2 },
] as const

type Section = typeof sections[number]['label']

export function ComposerTools({ chat, attach, experts, skills, running }: {
  chat: Conversation
  attach: (kind: 'file' | 'folder') => void
  experts: ReactNode
  skills: ReactNode
  running: boolean
}) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [section, setSection] = useState<Section>()
  const [open, setOpen] = useState(false)
  const close = () => menu.current?.hidePopover()
  const activeRow = () => menu.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')
  const focusPanel = () => requestAnimationFrame(() =>
    panel.current?.querySelector<HTMLElement>('input,button:enabled,a')?.focus())

  useLayoutEffect(() => {
    const row = activeRow(), flyout = panel.current, menuBox = menu.current
    if (!row || !flyout || !menuBox) return
    // Keep search stationary when the filtered list shrinks near a window edge.
    let top = Infinity
    function place() {
      if (!row || !flyout || !menuBox) return
      const rect = row.getBoundingClientRect()
      const bounds = menuBox.getBoundingClientRect()
      const width = flyout.offsetWidth
      const left = rect.right + width + 12 <= innerWidth ? rect.right + 4 : rect.left - width - 4
      const above = bounds.top < menuBox.parentElement!.getBoundingClientRect().top
      const start = above ? 8 : bounds.top
      const end = above ? bounds.bottom : innerHeight - 8
      flyout.style.maxHeight = Math.min(392, end - start) + 'px'
      top = Math.max(start, Math.min(top, rect.top, end - flyout.offsetHeight))
      flyout.style.left = Math.max(8, left) + 'px'
      flyout.style.top = top + 'px'
    }
    function move() { top = Infinity; place() }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(flyout)
    window.addEventListener('resize', move)
    window.addEventListener('scroll', move, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', move)
      window.removeEventListener('scroll', move, true)
    }
  }, [section])

  return <div className="attach-wrap">
    <button type="button" className="ghost composer-plus" aria-label="添加文件和工具" title="新增文件"
      popoverTarget={id} aria-expanded={open} aria-haspopup="true">
      {open ? <X size={17} /> : <WorkspaceIcon name="plusComposer" size={20} />}
    </button>
    <div id={id} ref={menu} popover="auto" className="composer-tools" onToggle={event => {
      setOpen(event.newState === 'open')
      if (event.newState === 'closed') setSection(undefined)
    }} onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      const inPanel = panel.current?.contains(event.target as Node)
      if (section && (event.key === 'Escape' || (inPanel && event.key === 'ArrowLeft' && !(event.target instanceof HTMLInputElement)))) {
        event.preventDefault()
        activeRow()?.focus()
        setSection(undefined)
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault()
        const container = inPanel ? panel.current : menu.current
        const rows = Array.from(container?.querySelectorAll<HTMLElement>(inPanel
          ? 'input,button:enabled,a' : ':scope > button:enabled') ?? [])
        const i = rows.indexOf(event.target as HTMLElement)
        rows[(i + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus()
      }
    }}>
      <button type="button" onMouseEnter={() => setSection(undefined)} onClick={() => { close(); attach('file') }}>
        <Paperclip size={16} />添加文件
      </button>
      <button type="button" onMouseEnter={() => setSection(undefined)} onClick={() => { close(); attach('folder') }}>
        <Folder size={16} />引用文件夹
      </button>
      <hr />
      {sections.map(({ label, icon: Icon }) => (
        <button type="button" key={label} aria-expanded={section === label} disabled={label === '专家' && running}
          onMouseEnter={() => setSection(label)}
          onClick={() => { setSection(label); focusPanel() }}
          onKeyDown={event => {
            if (event.key === 'ArrowRight') { event.preventDefault(); setSection(label); focusPanel() }
          }}>
          <Icon size={16} />{label}<ChevronRight size={15} />
        </button>
      ))}
      {section && <div key={section} className="tool-flyout" aria-label={section} role="group" ref={panel}>
        {section === '连接器' ? <ConnectorPicker chat={chat} close={close} /> :
          <div className="tool-options" onClick={e => { if ((e.target as Element).closest('button')) close() }}>
            {section === '专家' ? experts : skills}
          </div>}
      </div>}
    </div>
  </div>
}
