import { useContext, useLayoutEffect, useMemo, type ReactNode, type RefObject } from 'react'
import { ReadingContext, type Position } from './reading'

function read(key:string) {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') }
  catch { return null }
}

function save(key:string,value:unknown) {
  try { localStorage.setItem(key,JSON.stringify(value)) }
  catch { /* 本机存储不可用时仍可阅读 */ }
}

// 仅在打开文件时取一次目标位置，滚动过程中不能把记录反向传回预览器。
export function ReadingMemory({storage,children}:{storage:string;children:ReactNode}) {
  const reading = useMemo(()=>{
    let last = read(storage)
    return {
      storage,
      target:typeof last==='string' ? {anchor:last} : undefined,
      locate:({anchor}:Position)=>{
        if (anchor && last!==anchor && /^(page|slide|sheet|part)=\d+$/.test(anchor)) {
          last = anchor
          save(storage,anchor)
        }
      },
    }
  },[storage])
  return <ReadingContext.Provider value={reading}>{children}</ReadingContext.Provider>
}

export function useScrollMemory(ref:RefObject<HTMLElement|null>,ready:boolean,part='body') {
  const {storage} = useContext(ReadingContext)
  useLayoutEffect(()=>{
    const el = ref.current
    if (!el || !storage || !ready) return
    const key = storage+':'+part
    let position = read(key)
    let pending = 0
    function restore() {
      if (!el || !position || !Number.isFinite(position.top)) return
      const height = el.scrollHeight-el.clientHeight
      if (height<=0) return
      el.scrollTop = position.height>0 && height!==position.height
        ? position.top*height/position.height : position.top
      el.scrollLeft = position.left || 0
    }
    function record() {
      if (!el || !el.clientHeight) return
      position = {top:el.scrollTop,left:el.scrollLeft,height:el.scrollHeight-el.clientHeight}
      window.clearTimeout(pending)
      pending = window.setTimeout(()=>save(key,position),200)
    }
    restore()
    el.addEventListener('scroll',record)
    const observer = window.ResizeObserver && new ResizeObserver(restore)
    observer?.observe(el)
    // Word 会异步完成分页。Markdown 只跟随视口尺寸，输入换行不应移动阅读位置。
    if (part!=='body' && el.firstElementChild) observer?.observe(el.firstElementChild)
    return ()=>{
      observer?.disconnect()
      el.removeEventListener('scroll',record)
      window.clearTimeout(pending)
      if (position) save(key,position)
    }
  },[storage,ready,part,ref])
}
