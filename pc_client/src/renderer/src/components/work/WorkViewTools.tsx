import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Columns3, List, SlidersHorizontal } from 'lucide-react'
import { TaskMenu } from './TaskFields'
import type { Layout } from './taskListModel'

type Display<C extends string, G extends string> = {
  view: Layout<C,G>
  defaults: Layout<C,G>
  change: (patch:Partial<Layout<C,G>>) => void
  groups: Partial<Record<G,string>>
  labels: Partial<Record<C,string>>
}

export function WorkViewTools<C extends string, G extends string>({ view, defaults, change, labels, groups }: Display<C,G>) {
  const { board, columns, density, hidden } = view
  const available = columns.filter(c => labels[c])
  function move(c:C, offset:number) {
    const target = available[available.indexOf(c) + offset]
    change({ columns: columns.map(col => col === c ? target : col === target ? c : col) })
  }
  return <>
    <button aria-label={board ? '切换到列表' : '切换到看板'} title={board ? '切换到列表 (V)' : '切换到看板 (V)'}
      onClick={() => change({board:!board})}>
      {board ? <List size={16}/> : <Columns3 size={16}/>}<span>{board ? '列表' : '看板'}</span>
    </button>
    <TaskMenu label="视图" active={view.group !== defaults.group || !!hidden.length}
      trigger={<><SlidersHorizontal size={15}/><span>视图</span></>}>
      {close => <div className="task-layout-menu">
        <label>列表分组<select aria-label="列表分组" value={view.group} disabled={board}
          onChange={e => change({group:e.target.value as G})}>
          {(Object.keys(groups) as G[]).map(k => groups[k] && <option key={k} value={k}>{groups[k]}</option>)}
        </select></label>
        {board && <small>看板按状态分列</small>}
        <div className="task-ranks">
          {(['紧凑', '标准', '摘要'] as const).map(d => <button key={d} aria-pressed={density === d}
            onClick={() => { change({density:d}); close() }}>{d}</button>)}
        </div>
        <strong>显示字段与列表顺序</strong>
        {available.map((c,i) => <div className="task-col-pref" key={c}>
          <label><input type="checkbox" checked={!hidden.includes(c)} onChange={e =>
            change({hidden:e.target.checked ? hidden.filter(x => x !== c) : [...hidden,c]})}/>{labels[c]}</label>
          <button aria-label={'上移' + labels[c]} disabled={!i} onClick={() => move(c,-1)}><ArrowUp size={13}/></button>
          <button aria-label={'下移' + labels[c]} disabled={i === available.length - 1} onClick={() => move(c,1)}><ArrowDown size={13}/></button>
        </div>)}
        <footer><button onClick={() => change({...defaults,board})}>恢复默认布局</button>
          <button className="project-btn primary" onClick={close}>完成</button></footer>
      </div>}
    </TaskMenu>
  </>
}

export function SortMenu<S extends string>({ labels, sort, reverse, change }: {
  labels:Record<S,string>; sort:S; reverse:boolean; change:(patch:{sort:S;reverse:boolean}) => void
}) {
  return <TaskMenu label="排序" active={sort !== 'default'} trigger={<><ArrowUpDown size={15}/><span>排序</span></>}>
    {close => (Object.keys(labels) as S[]).map(k => <button key={k} className="task-option"
      aria-pressed={sort === k} onClick={() => {
        change({ sort:k, reverse:k !== 'default' && k === sort && !reverse })
        close()
      }}>{labels[k]}{sort === k && (k === 'default' ? <Check size={14}/> : reverse ? <ArrowDown size={14}/> : <ArrowUp size={14}/>)}</button>)}
  </TaskMenu>
}

export function ColumnGrip<C extends string>({ column, widths, resize }: {
  column:C; widths: Partial<Record<C,number>>; resize:(sizes:Partial<Record<C,number>>) => void
}) {
  return <span className="task-col-grip" title="拖动调宽，双击还原"
    onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
      const box = e.currentTarget.parentElement!.getBoundingClientRect()
      const size = Math.max(column === 'priority' ? 72 : 100, Math.min(320,Math.round(box.right - e.clientX)))
      resize({...widths,[column]:size})
    }} onDoubleClick={() => {
      const next = {...widths}
      delete next[column]
      resize(next)
    }}/>
}

export function useTableWidth(board: boolean) {
  const table = useRef<HTMLTableElement>(null)
  const [width, measure] = useState(960)
  useLayoutEffect(() => {
    const area = table.current?.parentElement
    if (!area || !window.ResizeObserver) return
    const resize = () => { if (area.clientWidth > 0) measure(area.clientWidth) }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(area)
    return () => observer.disconnect()
  }, [board])
  return {table,width}
}

export type ViewPosition = {top:number; left?:number; lanes?:number[]}

export function useWorkPosition(storage:string | undefined, saved:ViewPosition, view:object, selected:string | undefined, panel:boolean, ready:boolean) {
  const scroll = useRef<HTMLDivElement>(null)
  const lanes = () => Array.from(scroll.current?.querySelectorAll<HTMLElement>('.task-cards') ?? [])
  useLayoutEffect(() => {
    const el = scroll.current
    if (!el || !ready) return
    el.scrollTop = saved.top
    el.scrollLeft = saved.left ?? 0
    lanes().forEach((lane,i) => { lane.scrollTop = saved.lanes?.[i] ?? 0 })
  },[ready])
  useLayoutEffect(() => () => {
    const el = scroll.current
    if (!el || !storage) return
    const position = {top:el.scrollTop,left:el.scrollLeft,lanes:lanes().map(lane => lane.scrollTop)}
    try { sessionStorage.setItem(storage, JSON.stringify({view,selected,...position})) }
    catch { /* 存储不可用时仅保留当前页面 */ }
  },[storage,view,selected])
  useLayoutEffect(() => {
    if (panel && selected) scroll.current?.querySelector('[aria-current]')?.scrollIntoView?.({block:'nearest',inline:'nearest'})
  },[panel,selected])
  function reset() {
    if (!scroll.current) return
    scroll.current.scrollTop = scroll.current.scrollLeft = 0
    for (const lane of lanes()) lane.scrollTop = 0
  }
  return {scroll,reset}
}
