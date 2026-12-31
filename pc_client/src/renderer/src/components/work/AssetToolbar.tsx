import { ArrowDownWideNarrow, ArrowUpNarrowWide, Check, ChevronDown, FilePlus2, FolderPlus, LayoutGrid,
  List, ListFilter, Maximize, Minimize, Plus, Search, SlidersHorizontal, Upload, X } from 'lucide-react'
import { WindowControls } from '../shell/StudioChrome'
import { TaskMenu } from './TaskFields'
import { assetFilters, assetLayout, ranges, sorting, types, type AssetView, type assetRows } from './assetView'

type Props = {
  view:AssetView
  data:ReturnType<typeof assetRows>
  owner:boolean
  busy:boolean
  expanded:boolean
  windowControls:boolean
  toggleExpanded:()=>void
  change:(patch:Partial<AssetView>)=>void
  create:(kind:'file'|'folder')=>void
  upload:()=>void
}

export function AssetToolbar({view,data,owner,busy,expanded,windowControls,toggleExpanded,change,create,upload}:Props) {
  const {query,type,pending,cards,density,range,tree} = view
  const {counts,sort,desc} = data
  const count = Number(!!type) + Number(pending)
  const Sort = desc ? ArrowDownWideNarrow : ArrowUpNarrowWide
  const Switch = cards ? List : LayoutGrid
  const label = cards ? '切换到列表' : '切换到卡片'
  return <>
    <header className="tasks-toolbar">
      <div className="tasks-scopes" role="group" aria-label="资产范围">
        {ranges.map((name,i) => <button key={name} aria-pressed={range === name}
          title={['浏览项目目录','近 7 天更新的文件','本机收藏的文件和文件夹'][i]}
          onClick={() => change({range:name,dir:'',sort:'default',desc:false})}>
          {name}<small>{counts[i]}</small>
        </button>)}
      </div>
      <div className="tasks-actions">
        <label className="task-find"><Search size={15}/>
          <input type="search" placeholder="搜索文件和文件夹" aria-label="搜索文件和文件夹" value={query}
            onChange={e=>change({query:e.target.value})}/>
        </label>
        <TaskMenu label="筛选" active={!!count}
          trigger={<><ListFilter size={16}/><span>筛选</span>{!!count && <small>{count}</small>}</>}>
          {close=><div className="task-filters-menu">
            <strong>筛选项目资产</strong>
            <label>资产类型<select value={type} onChange={e=>change({type:e.target.value})}>
              <option value="">全部</option>
              {Object.entries(types).map(([key,name])=><option value={key} key={key}>{name}</option>)}
            </select></label>
            <label>本机状态<select value={pending ? 'pending' : ''} onChange={e=>change({pending:!!e.target.value})}>
              <option value="">全部</option><option value="pending">待下载</option>
            </select></label>
            <footer><button onClick={()=>change({...assetFilters,query})}>清除条件</button>
              <button className="project-btn primary" onClick={close}>完成</button></footer>
          </div>}
        </TaskMenu>
        <TaskMenu label="排序" active={view.sort !== 'default'} trigger={<><Sort size={16}/><span>排序</span></>}>
          {close=>(Object.keys(sorting) as Array<keyof typeof sorting>).map(key=>
            <button className="task-option" key={key} aria-pressed={key===sort} onClick={()=>{
              change({sort:key,desc:key===sort ? !desc : key!=='name'})
              close()
            }}>
              {key==='default' && range==='最近更新' ? '最近更新优先' : sorting[key]}
              {key===sort && (key==='default' ? <Check size={15}/> : <Sort size={15}/>)}
            </button>)}
        </TaskMenu>
        <button aria-label={label} title={label+' (V)'} onClick={()=>change({cards:!cards})}>
          <Switch size={16}/><span>{cards ? '列表' : '卡片'}</span>
        </button>
        <button className="asset-expand" aria-pressed={expanded} title={expanded?'退出全屏 (Esc)':'全屏'} onClick={toggleExpanded}>
          {expanded?<Minimize size={16}/>:<Maximize size={16}/>}<span>{expanded?'退出全屏':'全屏'}</span>
        </button>
        <TaskMenu label="视图" active={!tree || density!=='标准'} trigger={<><SlidersHorizontal size={16}/><span>视图</span></>}>
          {close=><div className="task-layout-menu">
            <strong>显示密度</strong>
            <div className="task-ranks">
              {['紧凑','标准','摘要'].map(d=><button key={d} aria-pressed={density===d}
                onClick={()=>change({density:d})}>{d}</button>)}
            </div>
            <div className="task-col-pref"><label>
              <input type="checkbox" checked={tree} onChange={e=>change({tree:e.target.checked})}/>显示文件目录
            </label></div>
            <footer><button onClick={()=>change(assetLayout)}>恢复默认布局</button>
              <button className="project-btn primary" onClick={close}>完成</button></footer>
          </div>}
        </TaskMenu>
        {owner && <>
          <button aria-label="上传文件" title="上传文件" disabled={busy} onClick={upload}>
            <Upload size={16}/><span>上传</span>
          </button>
          <TaskMenu label="新建" disabled={busy} className="project-btn primary"
            trigger={<><Plus size={16}/>新建<ChevronDown size={13}/></>}>
            {close=><>
              <button className="task-option" onClick={()=>{ close(); create('file') }}><FilePlus2 size={16}/>新建文档</button>
              <button className="task-option" onClick={()=>{ close(); create('folder') }}><FolderPlus size={16}/>新建文件夹</button>
            </>}
          </TaskMenu>
        </>}
      </div>
      {windowControls && <WindowControls/>}
    </header>
    {!!count && <div className="task-chips">
      {type && <button onClick={()=>change({type:''})}><span>类型 · {types[type as keyof typeof types]}</span><X size={13}/></button>}
      {pending && <button onClick={()=>change({pending:false})}><span>待下载</span><X size={13}/></button>}
      <button onClick={()=>change(assetFilters)}>清除全部</button>
    </div>}
  </>
}
