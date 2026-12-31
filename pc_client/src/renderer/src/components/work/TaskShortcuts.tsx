import { useEffect, useState, type RefObject } from 'react'
import { Keyboard } from 'lucide-react'
import { AppDialog } from '../AppDialog'

type Navigable = { key: string; editable?: boolean }

type Props<T extends Navigable> = {
  kind?: string
  scroll: RefObject<HTMLDivElement | null>
  visible: T[]
  selected?: string
  panel: boolean
  disabled?: boolean
  batch?: {
    enabled: boolean
    all: boolean
    toggle: (row:T, range:boolean) => void
    toggleAll: () => void
    clear: () => void
  }
  open: (row: T) => void
  select: (key: string) => void
  edit?: (row: T) => void
  quick?: () => void
  create?: () => void
  switchView: () => void
}

export function TaskShortcuts<T extends Navigable>({ kind = '任务', scroll, visible, selected, panel, disabled, batch, open, select, edit, quick, create, switchView }: Props<T>) {
  const [help, show] = useState(false)
  useEffect(() => {
    function handle(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      if (event.defaultPrevented || event.isComposing || disabled || event.altKey ||
        document.querySelector('.dialog-mask,.task-pop,[role="dialog"]') ||
        target.closest?.('textarea,select,input:not([type="checkbox"]),[contenteditable=true],.studio-menu')) return
      const key = event.key.toLowerCase()
      const index = visible.findIndex(r => r.key === selected)
      const active = visible[index]
      if (event.ctrlKey || event.metaKey) {
        if (key !== 'a' || !batch?.enabled || !window.getSelection()?.isCollapsed) return
        if (!batch.all) batch.toggleAll()
      } else if (key === '?') show(true)
      else if (key === '/') {
        const input = scroll.current?.closest('.tasks-list')?.querySelector<HTMLInputElement>('.task-find input')
        input?.focus()
        input?.select()
      } else if (key === 'n' && quick) quick()
      else if (key === 'c' && create) create()
      else if (key === 'v') switchView()
      else if (key === 'escape' && !panel && batch) batch.clear()
      else if (key === 'x' && active && batch) batch.toggle(active, event.shiftKey)
      else if (key === 'e' && active?.editable && edit) edit(active)
      else if (key === 'enter' && active && !target.closest?.('button,a,input')) open(active)
      else if (['j','k','arrowdown','arrowup'].includes(key) && visible.length) {
        const delta = key === 'j' || key === 'arrowdown' ? 1 : -1
        const row = visible[index < 0 ? (delta > 0 ? 0 : visible.length - 1) : Math.max(0,Math.min(index + delta,visible.length - 1))]
        if (panel) open(row)
        else select(row.key)
        requestAnimationFrame(() => {
          const title = scroll.current?.querySelector<HTMLButtonElement>('[aria-current] .task-name')
          title?.focus({preventScroll:true})
          title?.scrollIntoView?.({block:'nearest',inline:'nearest'})
        })
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  return <>
    <button className="task-keys" aria-label={kind+'快捷键'} title={kind+'快捷键 (?)'} onClick={() => show(true)}><Keyboard size={16}/></button>
    {help && <AppDialog title={kind+'快捷键'} className="task-key-help" onClose={() => show(false)}>
      <dl>{[
        ['搜索' + kind,'/'], [batch ? '切换列表与看板' : '切换时间线与列表','V'], ['上一条 / 下一条','↑ ↓ · K J'], ['打开详情','Enter'],
        ...(quick ? [['快捷创建','N'],['创建并继续','Ctrl + Enter']] : []),
        ...(create ? [['完整新建','C']] : []),
        ...(batch?.enabled ? [['编辑' + kind,'E'],['选择' + kind,'X'],['连续选择','Shift + 点击复选框'],['全选可编辑' + kind,'Ctrl + A']] : []),
        [batch ? '关闭面板或取消选择' : '关闭面板','Esc'], ['查看快捷键','?'],
      ].map(([name,key]) => <div key={name}><dt>{name}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
    </AppDialog>}
  </>
}
