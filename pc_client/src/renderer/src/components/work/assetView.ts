import { previewKind } from '@shared/filePreviewKind'
import type { Asset } from '@shared/models/project_asset'
import { assetName } from './AssetDocument'

export const ranges = ['全部资产','最近更新','我的收藏'] as const
export const sorting = {default:'目录顺序',name:'名称',size:'大小',updatedAt:'更新时间'}
export const types = {folder:'文件夹',markdown:'Markdown',docx:'Word',xlsx:'Excel',pptx:'PPT',pdf:'PDF',other:'其他'}
export const assetFilters = {query:'',type:'',pending:false}
export const assetLayout = {cards:false,tree:true,density:'标准'}
export const defaultView = {
  ...assetFilters,...assetLayout,range:ranges[0] as typeof ranges[number],dir:'',
  sort:'default' as keyof typeof sorting, desc:false, collapsed:[] as string[],
}
export type AssetView = typeof defaultView
export type AssetIndex = Map<string,Asset>

export function fileType(item:Asset) {
  if (item.kind === 'folder') return 'folder'
  const kind = previewKind(assetName(item))
  return Object.hasOwn(types,kind) ? kind as keyof typeof types : 'other'
}

export function trail(index:AssetIndex, parent?:string) {
  const path:Asset[] = []
  const seen = new Set<string>()
  while (parent && !seen.has(parent)) {
    const item = index.get(parent)
    if (item?.kind !== 'folder') break
    seen.add(parent)
    path.unshift(item)
    parent = item.parent
  }
  return path
}

export function locationOf(index:AssetIndex, item:Asset) {
  return ['全部文件',...trail(index,item.parent).map(a=>a.name)].join(' / ')
}

export function assetRows(assets:Asset[], contents:Asset[], view:AssetView, favorites:string[], today:string) {
  const term = view.query.trim().toLowerCase()
  const filtered = !!(term || view.type || view.pending)
  const from = new Date(today+'T00:00:00')
  from.setDate(from.getDate()-6)
  const all = assets.filter(a =>
    (!term || assetName(a).toLowerCase().includes(term)) &&
    (!view.type || view.type === fileType(a)) &&
    (!view.pending || (a.kind === 'file' && a.available === false)))
  const starred = new Set(favorites)
  const recent = all.filter(a=>a.kind === 'file' && a.updatedAt >= from.getTime())
  const stars = all.filter(a=>starred.has(a.id))
  const global = filtered || view.range !== '全部资产'
  const rows = view.range === '最近更新' ? recent : view.range === '我的收藏' ? stars : global ? all : contents
  const sort = view.sort === 'default' && view.range === '最近更新' ? 'updatedAt' : view.sort
  const desc = view.sort === 'default' ? sort === 'updatedAt' : view.desc
  const ordered = sort === 'default' ? rows : [...rows].sort((a,b) => {
    const diff = sort === 'name' ? a.name.localeCompare(b.name,'zh-CN',{numeric:true}) : a[sort] - b[sort]
    return (desc ? -diff : diff) || a.name.localeCompare(b.name,'zh-CN',{numeric:true})
  })
  return {rows:ordered,counts:[all.length,recent.length,stars.length],sort,desc,filtered,global,starred}
}

export function loadAssets(key:string, linked?:Asset) {
  let view = defaultView
  let selected = ''
  let top = 0
  let favorites:string[] = []
  try {
    const state = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (!linked && state?.view && Array.isArray(state.view.collapsed) && ranges.includes(state.view.range) &&
        Object.hasOwn(sorting,state.view.sort) && typeof state.view.query === 'string') {
      view = {...view,...state.view}
      selected = state.selected
      top = state.top
    }
    const prefs = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (prefs && typeof prefs.tree === 'boolean' && typeof prefs.cards === 'boolean' &&
        ['紧凑','标准','摘要'].includes(prefs.density)) {
      const {tree,cards,density} = prefs
      view = {...view,tree,cards,density}
    }
    if (Array.isArray(prefs?.favorites)) favorites = prefs.favorites
  } catch { /* 本机存储不可用 */ }
  if (linked) view = {...view,dir:linked.parent ?? ''}
  return {view,selected,top,favorites}
}
