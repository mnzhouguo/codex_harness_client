import { useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { FilePlus2, FolderInput, FolderOpen, FolderPlus, Star, Trash2, Upload } from 'lucide-react'
import { validDestination, type Asset } from '@shared/models/project_asset'
import { AppDialog, notify } from '../AppDialog'
import { locationOf, type AssetIndex } from './assetView'

export type AssetMenu = {item?:Asset;x:number;y:number}
type MenuProps = {
  menu:AssetMenu
  owner:boolean
  starred:boolean
  close:()=>void
  remove:(item:Asset)=>void
  move:(item:Asset)=>void
  favorite:(id:string)=>void
  locate:(item:Asset)=>void
  create:(action:'folder'|'file'|'upload',parent:string)=>void
}

export function AssetActions({menu,owner,starred,close,remove,move,favorite,locate,create}:MenuProps) {
  const panel = useRef<HTMLDivElement>(null)
  const {item,x,y} = menu
  useLayoutEffect(()=>{
    const el = panel.current!
    el.showPopover()
    el.style.left = Math.max(4,Math.min(x,innerWidth-el.offsetWidth-4))+'px'
    el.style.top = Math.max(4,Math.min(y,innerHeight-el.offsetHeight-4))+'px'
  },[x,y])
  const dir = item?.kind!=='file'
  return <div ref={panel} className="asset-menu" popover="auto" aria-label="文件操作"
    onToggle={e=>{if (e.newState==='closed') close()}} onClick={close}>
    {item && <>
      <button onClick={()=>favorite(item.id)}><Star size={15}/>{starred?'取消收藏':'收藏'}</button>
      <button onClick={()=>locate(item)}><FolderOpen size={15}/>定位到所在目录</button>
    </>}
    {owner && dir && <>
      {item && <hr/>}
      <button onClick={()=>create('file',item?.id ?? '')}><FilePlus2 size={15}/>新建文件</button>
      <button onClick={()=>create('folder',item?.id ?? '')}><FolderPlus size={15}/>新建文件夹</button>
      <button onClick={()=>create('upload',item?.id ?? '')}><Upload size={15}/>上传文件</button>
    </>}
    {owner && item && <>
      <hr/>
      <button onClick={()=>move(item)}><FolderInput size={15}/>移动到…</button>
      <button className="remove" onClick={()=>remove(item)}><Trash2 size={15}/>{dir?'删除文件夹':'删除文件'}</button>
    </>}
  </div>
}

type Move = (item:Asset,parent:string,beside?:Asset,after?:boolean)=>Promise<boolean>
export function MoveAsset({item,assets,index,move,busy,close}:{
  item:Asset;assets:Asset[];index:AssetIndex;move:Move;busy:boolean;close:()=>void
}) {
  const [target,setTarget] = useState(item.parent ?? '')
  const options = assets.filter(a=>a.kind==='folder' && validDestination(assets,item.id,a.id))
  const exists = assets.some(a=>(a.parent ?? '')===target && a.id!==item.id && a.name.toLowerCase()===item.name.toLowerCase())
  const valid = validDestination(assets,item.id,target) && target!==(item.parent ?? '') && !exists
  return <AppDialog title="移动到" className="asset-dialog" busy={busy} onClose={close}>
    <form className="ui-form" onSubmit={async e=>{e.preventDefault();if (valid && await move(item,target)) close()}}>
      <p>{locationOf(index,item)} / {item.name}</p>
      <label>目标文件夹<select value={target} disabled={busy} onChange={e=>setTarget(e.target.value)}>
        <option value="">全部文件</option>
        {options.map(a=><option value={a.id} key={a.id}>{locationOf(index,a)} / {a.name}</option>)}
      </select></label>
      {exists && <p role="alert">该目录已有同名内容，请选择其他文件夹。</p>}
      <footer><button type="button" disabled={busy} onClick={close}>取消</button>
        <button className="ink-btn" disabled={!valid || busy}>确认移动</button></footer>
    </form>
  </AppDialog>
}

type Drop = {id:string;position:'inside'|'before'|'after'}
export function useAssetDrag(assets:Asset[],enabled:boolean,move:Move) {
  const drag = useRef<Asset | null>(null)
  const [drop,setDrop] = useState<Drop>()
  function end() {
    drag.current = null
    setDrop(undefined)
  }
  return (target?:Asset) => {
    const id = target?.id ?? ''
    return {
      draggable:enabled && !!target,
      'data-drop':drop?.id===id ? drop.position : undefined,
      onDragStart(e:DragEvent) {
        if (!enabled || !target) return
        drag.current = target
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('application/x-project-asset',target.id)
      },
      onDragEnd:end,
      onDragOver(e:DragEvent) {
        const from = drag.current
        if (!from || !enabled || from.id===id) return
        const rect = e.currentTarget.getBoundingClientRect()
        const y = rect.height ? (e.clientY-rect.top)/rect.height : 0.5
        const inside = !target || (target.kind==='folder' && y>=0.25 && y<=0.75)
        const parent = inside ? id : (target.parent ?? '')
        if (!validDestination(assets,from.id,parent)) return setDrop(undefined)
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const position = inside ? 'inside' : y<0.5 ? 'before' : 'after'
        if (drop?.id!==id || drop.position!==position) setDrop({id,position})
      },
      onDragLeave(e:DragEvent) {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDrop(undefined)
      },
      onDrop(e:DragEvent) {
        const from = drag.current
        if (!from || !enabled || drop?.id!==id) return
        e.preventDefault()
        end()
        const inside = drop.position==='inside'
        void move(from,inside ? id : target?.parent ?? '',inside ? undefined : target,drop.position==='after')
      },
    }
  }
}

export async function moveAsset(project:string,item:Asset,siblings:Asset[],parent:string,beside?:Asset,after?:boolean) {
  const ids = siblings.map(a=>a.id).filter(key=>key!==item.id)
  if (beside) ids.splice(ids.indexOf(beside.id)+Number(!!after),0,item.id)
  else ids.push(item.id)
  const from = item.parent ?? ''
  if (from===parent && ids.every((key,i)=>siblings[i]?.id===key)) return true
  const action = parent===from ? {op:'asset_reorder'} : {op:'asset_move',id:item.id,from}
  try {
    await window.api.workRequest({...action,project,parent,ids})
    return true
  } catch (e) {
    notify(String(e),'移动失败')
    return false
  }
}
