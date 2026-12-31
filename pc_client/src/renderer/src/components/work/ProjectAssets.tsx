import { validDestination, type Asset } from '@shared/models/project_asset'
import type { Project } from '@shared/models/project'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { ArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, CloudCheck,
  FolderTree, Keyboard, PanelLeftClose, PanelLeftOpen, RefreshCw, Search, Upload, X } from 'lucide-react'
import { AppDialog, ask, notify } from '../AppDialog'
import { useAppStore } from '../../stores/app_store'
import { assetName, discardAssetDrafts, hasAssetDraft } from './AssetDocument'
import { accept, CreateAssetDialog, type AssetCreation } from './CreateAssetDialog'
import { AssetTree, indexAssets } from './AssetTree'
import { AssetToolbar } from './AssetToolbar'
import { FileWorkspace, PanelGrip } from './FileWorkspace'
import { useFileLayout, widths } from './fileLayout'
import { AssetEntries } from './AssetEntries'
import { AssetActions, MoveAsset, moveAsset, useAssetDrag, type AssetMenu } from './AssetOperations'
import { assetFilters, assetRows, loadAssets, trail, type AssetView } from './assetView'
import { useWorkPosition } from './WorkViewTools'
import { dayString } from './taskListModel'
import './asset-browser.css'

type Props = {
  initialId?: string
  onReturn?: () => void
  assets: Asset[]
  project: string
  title: string
  owner: boolean
  status?: string
  conflict?: Project['assetConflict']
}

export function ProjectAssets(props:Props) {
  const scope = useAppStore(s=>[s.cloudBaseUrl,s.cloudWorkspaceId,s.work.me,props.project].join('/'))
  return <Browser key={scope} scope={scope} {...props}/>
}

function Browser({initialId,onReturn,assets,project,title,owner,status,conflict,scope}:Props & {scope:string}) {
  const storage = 'asset-view-v1:'+scope
  const index = useMemo(()=>new Map(assets.map(a=>[a.id,a])),[assets])
  const tree = useMemo(()=>indexAssets(assets),[assets])
  const {children} = tree
  const [saved] = useState(()=>loadAssets(storage,index.get(initialId ?? '')))
  const [view,setView] = useState(saved.view)
  const [selected,select] = useState(initialId ?? saved.selected)
  const [preview,show] = useState(!!initialId)
  const [editing,setEditing] = useState(false)
  const [favorites,setFavorites] = useState(saved.favorites)
  const [dialog,setDialog] = useState<AssetCreation>()
  const [moving,setMoving] = useState<string>()
  const [busy,setBusy] = useState(false)
  const [menu,setMenu] = useState<AssetMenu>()
  const [today,setDay] = useState(dayString)
  const [dropping,setDropping] = useState(false)
  const [help,setHelp] = useState(false)
  const work = useRef<HTMLDivElement>(null)
  const [narrow,compact] = useState(false)
  const [overlay,toggle] = useState(false)
  const treePanel = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const uploadDir = useRef('')
  const dir = index.get(view.dir)?.kind==='folder' ? view.dir : ''
  const data = useMemo(()=>assetRows(assets,children.get(dir) ?? [],view,favorites,today),
    [assets,children,dir,view,favorites,today])
  const {rows,global,filtered,starred} = data
  const current = preview && index.get(selected)?.kind==='file' ? index.get(selected) : undefined
  const parent = current ? current.parent ?? '' : global ? '' : dir
  const crumbs = trail(index,parent)
  const {scroll,reset} = useWorkPosition(initialId ? undefined : storage,saved,view,selected,false,!!assets.length)
  const files = (rows.some(a=>a.id===current?.id) ? rows : children.get(parent) ?? []).filter(a=>a.kind==='file')
  const folders = assets.filter(a=>a.kind==='folder')
  const folded = folders.length>0 && folders.every(a=>view.collapsed.includes(a.id))
  const {cards,density} = view
  const reading = !!current
  const panels = useFileLayout(scope,reading,close,!!menu,view.tree,()=>setView(old=>({...old,tree:!old.tree})))
  const {layout,immersive,visible,showOutline,dismiss,wide,full} = panels
  const expanded = wide || full || immersive
  const rail = wide && !full && !immersive
  const showTree = current ? visible : narrow ? overlay : view.tree
  const [treeQuery,searchTree] = useState('')
  const term = current && treeQuery.trim().toLowerCase()
  const matches = term ? assets.filter(a=>assetName(a).toLowerCase().includes(term)) : undefined
  useLayoutEffect(()=>{
    const el = work.current
    if (reading || !el || !window.ResizeObserver) return
    const resize = () => {
      if (el.clientWidth) compact(el.clientWidth<=660)
      if (el.clientWidth>660) toggle(false)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[reading])
  const drag = useAssetDrag(assets,owner && !busy && !term && !global && view.sort==='default',move)
  const writable = owner && !busy
  const movingItem = moving ? index.get(moving) : undefined
  useEffect(()=>{
    const timer = setInterval(()=>setDay(dayString()),60000)
    return ()=>clearInterval(timer)
  },[])
  useEffect(()=>{
    try { localStorage.setItem(storage,JSON.stringify({tree:view.tree,cards,density,favorites})) }
    catch { /* 仅保留当前窗口设置 */ }
  },[storage,view.tree,cards,density,favorites])
  useLayoutEffect(()=>{
    if (current && showTree) treePanel.current?.querySelector('[aria-current]')?.scrollIntoView?.({block:'nearest'})
    if (!current) searchTree('')
  },[current?.id,showTree])
  useLayoutEffect(()=>{
    if (!current) treePanel.current?.querySelector('[aria-current]')?.scrollIntoView?.({block:'nearest'})
  },[dir])
  useEffect(()=>{
    if (assets.length && view.dir && !dir) setView(old=>({...old,dir:''}))
  },[assets.length,dir,view.dir])

  function favorite(id:string) {
    setFavorites(old=>old.includes(id) ? old.filter(key=>key!==id) : [...old,id])
  }
  function change(patch:Partial<AssetView>) {
    if (!reading && narrow && patch.tree!==undefined) {
      toggle(patch.tree)
      patch = {...patch,tree:view.tree}
    }
    if (Object.keys(patch).some(k=>k in assetFilters || ['dir','range','sort'].includes(k))) {
      toggle(false)
      reset()
      select('')
      show(false)
    } else if ('cards' in patch) show(false)
    setView(old=>({...old,...patch}))
  }
  function reveal(id:string) {
    const path = new Set(trail(index,id).map(a=>a.id))
    setView(old=>({...old,collapsed:old.collapsed.filter(k=>!path.has(k))}))
  }
  function enter(id:string,focus='') {
    change({...assetFilters,range:'全部资产',dir:id})
    reveal(id)
    select(focus)
    if (focus) requestAnimationFrame(()=>scroll.current?.querySelector('[aria-current]')?.scrollIntoView?.({block:'nearest'}))
  }
  function choose(item:Asset,fromTree=false) {
    if (item.id===current?.id) return
    setEditing(false)
    if (item.kind==='folder') {
      enter(item.id)
      if (fromTree && !narrow && !view.collapsed.includes(item.id)) change({collapsed:[...view.collapsed,item.id]})
      return
    }
    if (fromTree && !current && !view.tree) setView(old=>({...old,tree:true}))
    if (!term) reveal(item.parent ?? '')
    select(item.id)
    show(true)
  }
  function chooseInTree(item?:Asset) {
    if (!item) return enter('')
    if (!current || item.kind==='file') return choose(item,true)
    if (term) {
      searchTree('')
      reveal(item.id)
      return
    }
    const ids = view.collapsed
    change({collapsed:ids.includes(item.id) ? ids.filter(id=>id!==item.id) : [...ids,item.id]})
  }
  function close() {
    if (onReturn) return onReturn()
    toggle(false)
    show(false)
    requestAnimationFrame(()=>scroll.current?.querySelector<HTMLButtonElement>('[aria-current] .asset-open')?.focus({preventScroll:true}))
  }
  function context(e:MouseEvent,item?:Asset) {
    if (busy || (!owner && !item)) return
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    setMenu({item,x:e.type==='click' ? box.right-166 : e.clientX,y:e.type==='click' ? box.bottom+3 : e.clientY})
  }
  function actions(item?:Asset) {
    return {
      ...drag(item),
      onContextMenu:(e:MouseEvent)=>context(e,item),
      onKeyDown:(e:React.KeyboardEvent)=>{
        if (e.key==='Delete' && !e.repeat && item) void remove(item)
      },
    }
  }
  function create(action:AssetCreation['action'],destination=parent) {
    if (!writable) return
    if (action==='upload') {
      uploadDir.current = destination
      picker.current?.click()
    } else setDialog({action,parent:destination})
  }
  async function move(item:Asset,destination:string,beside?:Asset,after?:boolean) {
    if (!writable || !validDestination(assets,item.id,destination)) return false
    setBusy(true)
    const ok = await moveAsset(project,item,children.get(destination) ?? [],destination,beside,after)
    if (ok) reveal(destination)
    setBusy(false)
    return ok
  }
  async function remove(item: Asset) {
    setMenu(undefined)
    if (!owner || busy) return
    const targets = [item]
    for (const target of targets) targets.push(...(children.get(target.id) ?? []))
    const ids = targets.map((a) => a.id)
    const count = ids.length - 1
    const draft = ids.some((id) => hasAssetDraft(scope, id))
    if (
      !(await ask({
        title: item.kind === 'folder' ? '删除文件夹？' : '删除文件？',
        message:
          '将从项目中永久删除「' +
          item.name +
          '」' +
          (count ? '及其中的 ' + count + ' 项内容' : '') +
          '。' +
          (draft ? '未保存的修改也会丢失。' : '') +
          '此操作无法撤销。',
        action: '确认删除',
        danger: true,
      }))
    )
      return
    setBusy(true)
    try {
      const versions = Object.fromEntries(targets.map((a) => [a.id, a.version]))
      await window.api.workRequest({ op: 'asset_delete', project, id: item.id, versions, confirm: true })
      discardAssetDrafts(scope, ids)
      setFavorites(old=>old.filter(id=>!ids.includes(id)))
      if (ids.includes(dir) || (current && ids.includes(current.id))) enter(item.parent ?? '')
      else if (ids.includes(selected)) select('')
    } catch (e) {
      notify(String(e), '删除失败')
    } finally {
      setBusy(false)
    }
  }
  async function resolveConflict() {
    if (!conflict || busy) return
    if (assets.some((a) => hasAssetDraft(scope, a.id))) return notify('请先保存正在编辑的文档。')
    const confirmed = await ask({
      title: '保留本机副本并重新同步？',
      message:
        '将备份待同步文件的各版正文，然后按云端目录恢复。此项目的 ' +
        conflict.count +
        ' 项待同步操作将取消，包括新建、删除和排序。',
      action: '备份并恢复',
    })
    if (!confirmed) return
    setBusy(true)
    try {
      const { backup } = (await window.api.workRequest({
        op: 'asset_resolve',
        project,
        confirm: true,
        last: conflict.last,
      })) as { backup: string }
      enter('')
      if (backup) notify('本机修改已备份到 ' + backup, '已恢复同步')
    } catch (e) {
      notify(String(e), '未能恢复同步')
    } finally {
      setBusy(false)
    }
  }

  useEffect(()=>{
    if (current) return
    function shortcuts(e:KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || menu ||
          document.querySelector('.dialog-mask,.task-pop,[role=dialog]')) return
      const target = e.target as HTMLElement
      if (e.key==='Escape' && overlay) {
        toggle(false)
        return
      }
      if (target.closest?.('input,select,textarea,[contenteditable=true],.studio-menu,.asset-document')) return
      if (e.key==='?') setHelp(true)
      else if (e.key==='/') {
        const field = scroll.current?.closest('.tasks-list')?.querySelector<HTMLInputElement>('.task-find input')
        field?.focus()
        field?.select()
      } else if (e.key.toLowerCase()==='v') change({cards:!cards})
      else if (e.key==='Backspace' && dir && !global) enter(index.get(dir)?.parent ?? '',dir)
      else if (['ArrowDown','ArrowUp','j','k'].includes(e.key) && rows.length && !target.closest?.('.asset-nav')) {
        const delta = ['j','ArrowDown'].includes(e.key) ? 1 : -1
        const start = rows.findIndex(a=>a.id===selected)
        const next = start<0 ? delta>0 ? 0 : rows.length-1 : Math.max(0,Math.min(rows.length-1,start+delta))
        select(rows[next].id)
        requestAnimationFrame(()=>{
          const button = scroll.current?.querySelector<HTMLButtonElement>('[aria-current] .asset-open')
          button?.focus({preventScroll:true})
          button?.scrollIntoView?.({block:'nearest'})
        })
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown',shortcuts)
    return ()=>window.removeEventListener('keydown',shortcuts)
  })

  return <section className="asset-space tasks-surface" aria-label="项目资产" data-expanded={expanded} data-rail={rail}
    onDragOver={e=>{
      if (!e.dataTransfer.types?.includes('Files')) return
      if ((e.target as Element).closest('.asset-writing')) return setDropping(false)
      e.preventDefault()
      e.dataTransfer.dropEffect = writable ? 'copy' : 'none'
      if (writable) setDropping(true)
    }}
    onDragLeave={e=>{if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDropping(false)}}
    onDropCapture={e=>{
      if (!e.dataTransfer.files?.length) return
      setDropping(false)
      const files = Array.from(e.dataTransfer.files)
      if ((e.target as Element).closest('.asset-writing') && files.every(f=>f.type.startsWith('image/'))) return
      e.preventDefault()
      e.stopPropagation()
      if (writable) setDialog({action:'upload',parent,files})
    }}>
    <div className="tasks-list" data-reading={reading}>
      {(!current || !expanded) && <AssetToolbar view={narrow?{...view,tree:showTree}:view} data={data} owner={owner} busy={busy}
        expanded={expanded} windowControls={rail} toggleExpanded={full?panels.fullscreen:panels.toggleWide} change={change}
        create={action=>create(action)} upload={()=>create('upload')}/>}
      {owner && <input type="file" hidden multiple accept={accept} ref={picker} onChange={e=>{
        const files = Array.from(e.target.files ?? [])
        e.target.value = ''
        if (files.length) setDialog({action:'upload',parent:uploadDir.current,files})
      }}/>}
      {!current && conflict && <div className="tasks-notice" role="alert">
        {status || '同步冲突'} · {conflict.count} 项待处理
        {owner && <button disabled={busy} onClick={resolveConflict}>处理冲突</button>}
      </div>}
      <div className={current?'asset-work file-workspace':'asset-work'} ref={work} data-tree={showTree}
        role={current?'region':undefined} aria-label={current?'文件工作区':undefined}
        data-focus={immersive} data-outline={showOutline} data-width={layout.page}
        style={{'--file-side':layout.width+'px','--file-toc':layout.outlineWidth+'px','--file-page':widths[layout.page]+'px'} as CSSProperties}
        onPointerMove={e=>{
          if (immersive && visible && !menu && !e.buttons && (e.target as Element).closest('.asset-canvas')) dismiss()
        }}>
        {current && immersive && !visible && <div className="file-edge" onMouseEnter={panels.reveal} onMouseLeave={dismiss}/>}
        <aside className={current?'asset-nav file-side':'asset-nav'} aria-label="项目文件" hidden={!showTree}
          onMouseLeave={()=>{if (immersive && !menu) dismiss()}}>
          <header>
            {current ? <label className="task-find"><Search size={14}/><input aria-label="查找项目文件" placeholder="在目录中查找"
              value={treeQuery} onChange={e=>searchTree(e.target.value)}/>
              {treeQuery && <button aria-label="清除文件搜索" onClick={()=>searchTree('')}><X size={14}/></button>}
            </label> : <><FolderTree size={15}/>文件目录</>}
            {!!folders.length && !term && <button title={folded?'展开全部目录':'折叠全部目录'}
              onClick={()=>change({collapsed:folded?[]:folders.map(a=>a.id)})}>
              {folded?<ChevronsUpDown size={15}/>:<ChevronsDownUp size={15}/>}
            </button>}
          </header>
          <div ref={treePanel} className="asset-tree" aria-busy={busy}>
            <AssetTree index={tree} matches={matches} isOpen={id=>!view.collapsed.includes(id)} buttonProps={item=>({
              ...actions(item),
              'aria-current':(current ? item?.id===current.id : !global && dir===(item?.id ?? '')) || undefined,
              onClick:()=>chooseInTree(item),
            })}/>
            {matches?.length===0 && <p>没有匹配的文件</p>}
          </div>
          {current && <PanelGrip panels={panels}/>}
        </aside>
        {current && <FileWorkspace scope={scope} project={project} title={title} owner={owner} status={status}
          asset={current} panels={panels} files={files} crumbs={crumbs} editing={editing}
          linked={!!onReturn} starred={starred.has(current.id)}
          favorite={favorite} openMenu={context} select={choose} enter={enter} close={close}/>}
        <div className="asset-main" hidden={reading}>
          <nav className="asset-path" aria-label="资产路径">
            <button title={showTree?'收起文件目录':'显示文件目录'} onClick={()=>change({tree:!showTree})}>
              {showTree?<PanelLeftClose size={16}/>:<PanelLeftOpen size={16}/>}
            </button>
            {dir && !global && <button title="上一级" onClick={()=>enter(index.get(dir)?.parent ?? '',dir)}>
              <ArrowUp size={15}/>
            </button>}
            <div className="asset-crumbs">
              <button onClick={()=>enter('')}>全部文件</button>
              {crumbs.map(a=><button key={a.id} title={a.name} onClick={()=>enter(a.id)}>
                <ChevronRight size={13}/><span>{a.name}</span>
              </button>)}
              {global && <strong><ChevronRight size={13}/>
                {filtered ? '筛选结果' : view.range==='最近更新' ? '近 7 天更新' : '我的收藏'}
              </strong>}
            </div>
            <small>{rows.length} 项</small>
            <button aria-label="刷新文件" title="刷新文件" disabled={busy} onClick={()=>
              void window.api.workRequest({op:'asset_refresh',project}).catch(e=>notify(String(e)))}>
              <RefreshCw size={14}/>
            </button>
          </nav>
          <div ref={scroll} className="tasks-scroll asset-results" data-density={density}>
            <AssetEntries view={view} data={data} index={index} scope={scope} childrenById={children}
              selected={selected} owner={owner} choose={choose} change={change} actions={actions}
              favorite={favorite} menu={context}/>
          </div>
        </div>
      </div>
      <footer className="tasks-foot asset-footer" hidden={reading}>
        <span>{owner?'可编辑':'只读'}</span>
        {!conflict && status && <span role="status" title={status}>
          {status==='已同步' && <CloudCheck size={14}/>}<span>{status}</span>
        </span>}
        <button className="task-keys" title="资产快捷键 (?)" aria-label="资产快捷键" onClick={()=>setHelp(true)}><Keyboard size={16}/></button>
        <span className="tasks-progress">{assets.length-folders.length} 个文件 · {folders.length} 个文件夹</span>
      </footer>
    </div>
    {help && <AppDialog title="资产快捷键" className="task-key-help" onClose={()=>setHelp(false)}>
      <dl>{[
        ['搜索资产','/'],['切换列表与卡片','V'],['上一项 / 下一项','↑ ↓ · K J'],['打开所选项','Enter'],
        ['返回上一级','Backspace'],['系统全屏','F11'],['退出全屏或关闭预览','Esc'],
        ...(owner ? [['保存文档','Ctrl + S'],['删除所选项','Delete']] : []),
        ['查看快捷键','?'],
      ].map(([name,key])=><div key={name}><dt>{name}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
    </AppDialog>}
    {dropping && writable && <div className="asset-dropping"><Upload size={24}/>松开后确认上传到「{index.get(parent)?.name ?? '全部文件'}」</div>}
    {menu && <AssetActions menu={menu} owner={owner} starred={starred.has(menu.item?.id ?? '')}
      close={()=>setMenu(undefined)} remove={remove} create={create} move={a=>setMoving(a.id)}
      favorite={favorite} locate={a=>enter(a.parent ?? '',a.id)}/>}
    {owner && movingItem && <MoveAsset item={movingItem} assets={assets} index={index} move={move}
      busy={busy} close={()=>setMoving(undefined)}/>}
    {owner && dialog && <CreateAssetDialog dialog={dialog} title={title} project={project} assets={assets}
      close={()=>setDialog(undefined)} created={id=>{
        enter(dialog.action==='folder'?id:dialog.parent,id)
        show(dialog.action!=='folder')
        setEditing(dialog.action==='file')
        setDialog(undefined)
      }}/>}
  </section>
}
