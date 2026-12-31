import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export const widths = {舒适:800, 标准:960, 通栏:0}
export type PageWidth = keyof typeof widths
type Layout = { width:number; outlineWidth:number; page:PageWidth }
export const defaults:Layout = {width:220,outlineWidth:200,page:'标准'}
const clamp = (width:number)=>Math.max(180, Math.min(420,Math.round(width)))

function readLayout(key:string):Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    // 旧版的 outline 是左栏页签，不能用它自动展开右栏。
    if (saved) return {
      width:Number.isFinite(saved.width) ? clamp(saved.width) : defaults.width,
      outlineWidth:Number.isFinite(saved.outlineWidth) ? clamp(saved.outlineWidth) : defaults.outlineWidth,
      page:Object.hasOwn(widths,saved.page) ? saved.page : defaults.page,
    }
  } catch { /* 无法读取偏好时使用默认布局 */ }
  return defaults
}

export function useFileLayout(scope:string, active:boolean, close:()=>void, menu:boolean,
  tree:boolean, toggleTree:()=>void) {
  const key = 'asset-layout-v1:'+scope
  const [layout,setLayout] = useState(()=>readLayout(key))
  const [outline,setOutline] = useState(false)
  const [focus,setFocus] = useState(false)
  // 工具栏的全屏只展开当前工作区，F11 独立控制系统窗口。
  const [wide,setWide] = useState(false)
  const [full,setFull] = useState(false)
  const [peek,setPeek] = useState<'tree'|'outline'>()
  const timer = useRef(0)
  const immersive = active && focus
  const visible = immersive ? peek==='tree' : tree
  const showOutline = immersive ? peek==='outline' : outline
  function resize(side:'width'|'outlineWidth',width:number) {
    setLayout(old=>({...old,[side]:clamp(width)}))
  }
  function toggleSide() {
    if (immersive) setPeek(visible ? undefined : 'tree')
    else toggleTree()
  }
  function toggleOutline() {
    if (immersive) setPeek(showOutline ? undefined : 'outline')
    else setOutline(!outline)
  }
  function reveal() {
    window.clearTimeout(timer.current)
    if (immersive) timer.current = window.setTimeout(()=>setPeek('tree'),180)
  }
  function dismiss() {
    window.clearTimeout(timer.current)
    setPeek(undefined)
  }
  function toggleFocus() {
    dismiss()
    setFocus(!focus)
  }
  function toggleWide() {
    dismiss()
    setWide(old=>!old)
  }
  async function fullscreen() {
    dismiss()
    if (full) {
      if (document.fullscreenElement) await document.exitFullscreen()
      else setFull(false)
      return
    }
    try {
      await document.documentElement.requestFullscreen()
    } catch {
      // 宿主未提供系统全屏时，仍可在当前窗口内展开资产页。
      setFull(true)
    }
  }
  useEffect(()=>{
    if (!active) {
      setFocus(false)
      setOutline(false)
      dismiss()
    }
  },[active])
  useEffect(()=>{
    const sync = ()=>{
      setFull(document.fullscreenElement===document.documentElement)
      dismiss()
    }
    document.addEventListener('fullscreenchange',sync)
    return ()=>{
      window.clearTimeout(timer.current)
      document.removeEventListener('fullscreenchange',sync)
      if (document.fullscreenElement===document.documentElement) void document.exitFullscreen().catch(()=>{})
    }
  },[])
  useEffect(()=>{
    try { localStorage.setItem(key,JSON.stringify(layout)) } catch { /* 仅当前窗口生效 */ }
  },[key,layout])
  useLayoutEffect(()=>{
    function keys(e:KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.repeat || menu ||
          document.querySelector('.dialog-mask,.task-pop,[role=dialog],.menu-pop')) return
      const mod = e.ctrlKey || e.metaKey
      if (e.key==='F11') void fullscreen()
      else if (!active && !full && !wide) return
      else if (active && mod && e.key==='\\') toggleSide()
      else if (active && mod && e.shiftKey && e.key.toLowerCase()==='f') toggleFocus()
      else if (e.key==='Escape') {
        if (peek) dismiss()
        else if (full) void fullscreen()
        else if (document.fullscreenElement) return
        else if (focus) toggleFocus()
        else if (wide) toggleWide()
        else if (!(e.target as HTMLElement).closest?.('input,select,textarea')) close()
        else return
      } else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown',keys,true)
    return ()=>window.removeEventListener('keydown',keys,true)
  })
  return {layout,resize,changePage:(page:PageWidth)=>setLayout(old=>({...old,page})),
    visible,toggleSide,showOutline,toggleOutline,wide,toggleWide,full,fullscreen,immersive,toggleFocus,reveal,dismiss}
}
