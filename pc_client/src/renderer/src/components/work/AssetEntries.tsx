import type { HTMLAttributes, MouseEvent } from 'react'
import { ArrowDown, ArrowUp, CloudDownload, Ellipsis, Folder, FolderOpen, Search, Star } from 'lucide-react'
import type { Asset } from '@shared/models/project_asset'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { assetName, assetSize, hasAssetDraft } from './AssetDocument'
import { projectDate } from './ProjectDetails'
import { assetFilters, fileType, locationOf, sorting, types, type AssetIndex, type assetRows, type AssetView } from './assetView'

type Props = {
  view:AssetView
  scope:string
  data:ReturnType<typeof assetRows>
  index:AssetIndex
  childrenById:Map<string,Asset[]>
  selected?:string
  change:(patch:Partial<AssetView>)=>void
  owner:boolean
  choose:(asset:Asset)=>void
  actions:(asset:Asset)=>HTMLAttributes<HTMLElement>
  favorite:(id:string)=>void
  menu:(e:MouseEvent,item:Asset)=>void
}

export function StarAsset({item,active,toggle}:{item:Asset;active:boolean;toggle:(id:string)=>void}) {
  const label = active ? '取消收藏' : '收藏'
  return <button className="asset-star" aria-pressed={active} aria-label={label+' · '+item.name}
    title={label+'（仅本机）'} onClick={e=>{e.stopPropagation();toggle(item.id)}}>
    <Star size={15} fill={active?'currentColor':'none'}/>
  </button>
}

export function AssetEntries({view,scope,data,index,childrenById,selected,change,owner,choose,actions,favorite,menu}:Props) {
  const {rows,sort,desc,filtered,global,starred} = data
  const {cards,range,density} = view
  const header = (key:'name'|'size'|'updatedAt') => <div role="columnheader" className={'asset-'+key}
    aria-sort={key===sort ? desc ? 'descending' : 'ascending' : 'none'}>
    <button onClick={()=>change({sort:key,desc:key===sort ? !desc : key!=='name'})}>
      {sorting[key]}{key===sort && (desc ? <ArrowDown size={13}/> : <ArrowUp size={13}/>)}
    </button>
  </div>

  if (!rows.length) return <div className="project-empty">
    <span>{filtered ? <Search size={24}/> : range==='我的收藏' ? <Star size={24}/> : <FolderOpen size={24}/>}</span>
    <strong>{filtered ? '没有匹配的资产' : range==='最近更新' ? '近 7 天没有更新的文件' :
      range==='我的收藏' ? '还没有收藏' : view.dir ? '文件夹为空' : '还没有项目资产'}</strong>
    {filtered ? <button className="project-btn" onClick={()=>change(assetFilters)}>清除筛选</button>
      : range==='我的收藏' ? <p>点击文件或文件夹旁的星标，保存在本机收藏中。</p>
      : range==='最近更新' ? <button className="project-btn" onClick={()=>change({range:'全部资产'})}>浏览目录</button>
      : owner && <p>新建 Markdown 文档，或拖入 PDF、Word、Excel、PPT 文件。</p>}
  </div>
  const cell = cards ? undefined : 'cell'
  return <div className="asset-entries" data-cards={cards} role={cards?'list':'table'} aria-label={cards?'资产卡片':'资产列表'}>
    {!cards && <div role="row" className="asset-columns">
      {header('name')}<div role="columnheader" className="asset-type">类型</div>{header('size')}{header('updatedAt')}
      <div role="columnheader" aria-label="操作"/>
    </div>}
    {rows.map(item=>{
      const dir = item.kind==='folder'
      const name = assetName(item)
      const parent = locationOf(index,item)
      const type = types[fileType(item)]
      const size = dir ? (childrenById.get(item.id)?.length ?? 0)+' 项' : assetSize(item.size)
      const draft = owner && hasAssetDraft(scope,item.id)
      const secondary = global ? parent : density==='摘要' ? dir ? '包含 '+size+'内容' :
        type + (item.version ? ' · 版本 '+item.version : '') : ''
      return <div role={cards?'listitem':'row'} className="asset-entry" key={item.id}
        aria-current={item.id===selected || undefined} {...actions(item)}
        onClick={e=>{if (!(e.target as Element).closest('button')) choose(item)}}>
        <div className="asset-entry-name" role={cell}>
          {dir ? <Folder className="asset-folder" size={cards?34:20}/> : <FileTypeIcon path={name} size={cards?34:21}/>}
          <div>
            <button className="asset-open" title={parent+' / '+name} onClick={()=>choose(item)}>{item.name}</button>
            {secondary && <small title={secondary}>{secondary}</small>}
          </div>
          {draft ? <span className="asset-flag">未保存</span> : !dir && item.available===false &&
            <span className="asset-flag" title="待下载"><CloudDownload size={14}/><span>待下载</span></span>}
        </div>
        <div role={cell} className="asset-type">{type}</div>
        <div role={cell} className="asset-size">{size}</div>
        <div role={cell} className="asset-updatedAt"><time>{projectDate(item.updatedAt) || '—'}</time></div>
        <div role={cell} className="asset-row-tools">
          <StarAsset item={item} active={starred.has(item.id)} toggle={favorite}/>
          <button title="更多操作" aria-label={'更多操作 · '+item.name} onClick={e=>menu(e,item)}><Ellipsis size={16}/></button>
        </div>
      </div>
    })}
  </div>
}
