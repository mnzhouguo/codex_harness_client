import { useState, type MouseEvent, type ReactNode } from 'react'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Columns2, Ellipsis, Focus,
  ListTree, Maximize, Minimize, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import type { Asset } from '@shared/models/project_asset'
import { previewKind } from '@shared/filePreviewKind'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { OutlineHost } from '../preview/DocumentOutline'
import { ReadingMemory } from '../preview/ReadingMemory'
import { WindowControls } from '../shell/StudioChrome'
import { AssetDocument, assetName } from './AssetDocument'
import { StarAsset } from './AssetEntries'
import { TaskMenu } from './TaskFields'
import { defaults, type useFileLayout, widths, type PageWidth } from './fileLayout'
import './file-workspace.css'

type Panels = ReturnType<typeof useFileLayout>

export function PanelGrip({panels, right=false}:{panels:Panels; right?:boolean}) {
  const side = right ? 'outlineWidth' : 'width'
  const width = panels.layout[side]
  return <div role="separator" aria-label={right?'调整大纲宽度':'调整文件目录宽度'} aria-orientation="vertical" tabIndex={0}
    aria-valuemin={180} aria-valuemax={420} aria-valuenow={width} className="file-grip"
    title="拖动调整宽度，双击还原" onDoubleClick={()=>panels.resize(side,defaults[side])}
    onKeyDown={e=>{
      if (e.key!=='ArrowLeft' && e.key!=='ArrowRight') return
      e.preventDefault()
      panels.resize(side,width+((e.key==='ArrowRight')!==right?16:-16))
    }}
    onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
    onPointerMove={e=>{
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
      const box = e.currentTarget.parentElement!.getBoundingClientRect()
      panels.resize(side,right ? box.right-e.clientX : e.clientX-box.left)
    }}/>
}

type Props = {
  panels:Panels
  scope:string
  project:string
  title:string
  owner:boolean
  status?:string
  asset:Asset
  files:Asset[]
  crumbs:Asset[]
  editing:boolean
  linked:boolean
  starred:boolean
  favorite:(id:string)=>void
  openMenu:(e:MouseEvent,item:Asset)=>void
  select:(item:Asset)=>void
  enter:(id:string)=>void
  close:()=>void
}

export function FileWorkspace({asset,panels,files,crumbs,scope,project,title,owner,status,
  editing,linked,starred,favorite,openMenu,select,enter,close}:Props) {
  const {layout,changePage,visible,toggleSide,showOutline,toggleOutline,wide,toggleWide,full,fullscreen,immersive,toggleFocus,dismiss} = panels
  const expanded = wide || full
  const [host,setHost] = useState<HTMLDivElement|null>(null)
  const at = files.findIndex(a=>a.id===asset.id)
  const name = assetName(asset)
  const md = previewKind(name)==='markdown'
  const path = [title,...crumbs.map(a=>a.name),name].join(' / ')
  function header(controls:ReactNode,state:string) {
    return <header className="file-head">
      <button className="file-back" onClick={close} title={linked?'关闭预览':'返回列表'}>
        <ArrowLeft size={16}/>{linked?'关闭预览':'返回列表'}
      </button>
      <button className="file-tool" onClick={toggleSide} aria-expanded={visible}
        aria-label={visible?'收起文件目录':'显示文件目录'} title={(visible?'收起文件目录':'显示文件目录')+' (Ctrl+\\)'}>
        {visible?<PanelLeftClose size={16}/>:<PanelLeftOpen size={16}/>}
      </button>
      <div className="file-location" title={path}>
        {!immersive && (expanded || crumbs.length>0) && <div className="file-folders">
          {expanded && <button onClick={()=>enter('')}><span>{title}</span></button>}
          {crumbs.map((a,i)=><button key={a.id} onClick={()=>enter(a.id)}>{(expanded || i>0) && <ChevronRight size={13}/>}<span>{a.name}</span></button>)}
          <ChevronRight size={13}/>
        </div>}
        <FileTypeIcon path={name} size={19}/>
        <strong>{name}</strong>
      </div>
      <span className="file-state" title={status || state} data-dirty={state==='未保存'}>
        {state==='已保存' && <Check size={13}/>}{state}
      </span>
      <div className="file-steps">
        <button className="file-tool" title="上一个文件" disabled={at<=0} onClick={()=>select(files[at-1])}><ChevronLeft size={16}/></button>
        <button className="file-tool" title="下一个文件" disabled={at<0 || at===files.length-1} onClick={()=>select(files[at+1])}><ChevronRight size={16}/></button>
      </div>
      {controls}
      <StarAsset item={asset} active={starred} toggle={favorite}/>
      {md && <TaskMenu label="正文宽度" className="file-tool" trigger={<Columns2 size={16}/>}>
        {hide=>(Object.keys(widths) as PageWidth[]).map(w=><button key={w} className="task-option"
          aria-pressed={layout.page===w} onClick={()=>{changePage(w);hide()}}>
          {w}{widths[w] ? ' · '+widths[w]+' px' : ''}{w===layout.page && <Check size={14}/>}
        </button>)}
      </TaskMenu>}
      <button className="file-toc" aria-label="大纲" aria-pressed={showOutline}
        aria-expanded={showOutline} title={showOutline?'收起文档大纲':'显示文档大纲'} onClick={toggleOutline}>
        <ListTree size={16}/><span>大纲</span>
      </button>
      <button className="file-focus" aria-pressed={immersive} aria-label={immersive?'退出专注':'专注'} onClick={toggleFocus}
        title={(immersive?'退出专注':'专注模式')+' (Ctrl+Shift+F)'}>
        <Focus size={16}/><span>{immersive?'退出专注':'专注'}</span>
      </button>
      {wide && !full && !immersive && <button title="退出全屏 (Esc)" onClick={toggleWide}>
        <Minimize size={16}/>退出全屏
      </button>}
      {(full || immersive) && <button className="file-tool" title={(full?'退出系统全屏':'系统全屏')+' (F11)'} aria-label={full?'退出系统全屏':'系统全屏'}
        onClick={()=>void fullscreen()}>{full?<Minimize size={16}/>:<Maximize size={16}/>}</button>}
      <button className="file-tool" title="文件操作" onClick={e=>openMenu(e,asset)}><Ellipsis size={16}/></button>
      {(wide || immersive) && !full && <WindowControls/>}
    </header>
  }
  return <>
    <aside className="file-toc-panel" hidden={!showOutline} aria-label="文档大纲">
      <header><ListTree size={15}/>文档大纲
        <button aria-label="收起文档大纲" onClick={toggleOutline}><X size={15}/></button>
      </header>
      <div className="file-outline" ref={setHost}/>
      <PanelGrip panels={panels} right/>
    </aside>
    <OutlineHost.Provider value={{element:host,visible:showOutline,follow:dismiss}}>
      <ReadingMemory key={asset.id} storage={'asset-position-v1:'+scope+'/'+asset.id}>
        <AssetDocument asset={asset} scope={scope} project={project} owner={owner} initialEdit={editing} renderHeader={header}/>
      </ReadingMemory>
    </OutlineHost.Provider>
  </>
}
