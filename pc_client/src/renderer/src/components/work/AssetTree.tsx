import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { ChevronDown, ChevronRight, Files, Folder, FolderOpen } from 'lucide-react'
import type { Asset } from '@shared/models/project_asset'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { assetName } from './AssetDocument'
import { projectDate } from './ProjectDetails'
import './assets.css'

export function indexAssets(assets: Asset[]) {
  const names = new Set<string>()
  const duplicates = new Set<string>()
  const children = new Map<string, Asset[]>()
  for (const a of assets) {
    if (names.has(a.name)) duplicates.add(a.name)
    names.add(a.name)
    const dir = a.parent || ''
    if (!children.has(dir)) children.set(dir, [])
    children.get(dir)!.push(a)
  }
  for (const items of children.values()) {
    items.sort(
      (a, b) =>
        (a.sortIndex ?? Infinity) - (b.sortIndex ?? Infinity) ||
        Number(b.kind === 'folder') - Number(a.kind === 'folder') ||
        a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
    )
  }
  return { children, duplicates }
}

type Props = {
  index: ReturnType<typeof indexAssets>
  isOpen: (id: string) => boolean
  buttonProps: (asset?: Asset) => ButtonHTMLAttributes<HTMLButtonElement>
  matches?: Asset[]
  checkbox?: (file: Asset) => ReactNode
}

export function AssetTree({ index, isOpen, buttonProps, matches, checkbox }: Props) {
  function row(a: Asset, depth: number) {
    const dir = a.kind === 'folder'
    const expanded = isOpen(a.id)
    const Icon = expanded ? FolderOpen : Folder
    const Toggle = expanded ? ChevronDown : ChevronRight
    const name = assetName(a)
    const props = {
      className: 'asset-item',
      style: { paddingLeft: 10 + Math.min(depth, 7) * 14 },
      title: name + ' · ' + projectDate(a.updatedAt),
    }
    const content = <>
      {dir ? (
        <>
          <Toggle size={13} />
          <Icon className="asset-folder" size={18} />
        </>
      ) : (
        <>
          {checkbox ? checkbox(a) : <span className="asset-indent" />}
          <FileTypeIcon path={name} size={19} />
        </>
      )}
      <span className="asset-label">
        <span>{a.name}</span>
        {index.duplicates.has(a.name) && <time>{projectDate(a.updatedAt)}</time>}
      </span>
    </>
    return (
      <li key={a.id}>
        {!dir && checkbox ? <label {...props}>{content}</label> : (
          <button type="button" {...props} aria-expanded={dir && !matches ? expanded : undefined}
            {...buttonProps(a)}>{content}</button>
        )}
        {!matches && dir && expanded && tree(a.id, depth + 1)}
      </li>
    )
  }
  function tree(id: string, depth: number): ReactNode {
    const items = index.children.get(id)
    return items?.length ? <ul>{items.map(a => row(a, depth))}</ul> : null
  }
  if (matches) return <ul>{matches.map(a => row(a, 0))}</ul>
  return <>
    <button type="button" className="asset-item root" {...buttonProps()}>
      <Files size={16} />
      全部文件
    </button>
    {tree('', 0)}
  </>
}
