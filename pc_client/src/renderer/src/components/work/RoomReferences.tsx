import { useMemo, useState } from 'react'
import type { Asset } from '@shared/models/project_asset'
import { AssetTree, indexAssets } from './AssetTree'
import { AppDialog } from '../AppDialog'
import { FileText, ListChecks, Target, User } from 'lucide-react'
import { planStages, type Project, type WorkSnapshot } from '@shared/models/project'
import { phaseName } from './Phase'
import type { RoomRef } from './room'

const categories = { member: '成员', plan: '计划', task: '任务', file: '文档' }
const icons = { member: User, plan: Target, task: ListChecks, file: FileText }
export type Choice = Pick<RoomRef, 'kind' | 'id'> & { name: string; detail?: string }
type Draft = { body: string; refs: RoomRef[] }

export type Resource = Exclude<RoomRef['kind'], 'member' | 'all'>

export function useRoomMembers(project: Project, person: (id:string) => string, people: WorkSnapshot['people']) {
  const members = [
    ...new Set(
      [project.owner, ...(project.members ?? []), project.developer, project.tester].filter(
        (id): id is string => !!id,
      ),
    ),
  ]
  const mentions = useMemo(() => {
    const names = new Map(people?.map(p => [p.id, p.name]))
    const counts = new Map<string, number>()
    for (const id of members) counts.set(person(id), (counts.get(person(id)) ?? 0) + 1)
    return new Map(members.map(id => {
      const label = person(id)
      return [id, counts.get(label) === 1 ? label : label + '（' + (names.get(id) || id) + '）']
    }))
  }, [people, project.members, project.owner, project.developer, project.tester])
  return {members,mentions}
}

export function referenceChoices(project: Project, kind: Resource, person: (id: string) => string): Choice[] {
  if (kind === 'plan') {
    const progress = new Map<string, { done: number; total: number }>()
    for (const task of project.tasks ?? []) {
      if (!task.plan || task.status === 'cancelled') continue
      const count = progress.get(task.plan) ?? { done: 0, total: 0 }
      count.total++
      if (task.status === 'done') count.done++
      progress.set(task.plan, count)
    }
    return (project.plans ?? []).map(p => {
      const count = progress.get(p.id)
      const stage = p.stage === 'paused' ? '已暂停' : planStages[p.stage]
      return { kind, id: p.id, name: p.title,
        detail: count ? stage + ' · 已完成 ' + count.done + '/' + count.total : stage }
    })
  }
  if (kind === 'task') {
    const plans = new Map(project.plans?.map(p => [p.id, p.title]))
    return (project.tasks ?? []).map(task => {
      const detail = [plans.get(task.plan ?? ''), task.assignee && person(task.assignee), phaseName(task.status)]
      return { kind, id: task.id, name: task.title, detail: detail.filter(Boolean).join(' · ') }
    })
  }
  const assets = new Map(project.assets?.map(a => [a.id, a]))
  const rows: Choice[] = []
  for (const a of assets.values()) {
    if (a.kind !== 'file') continue
    let parent = a.parent
    const path = new Set<string>()
    while (parent && !path.has(parent) && assets.has(parent)) {
      path.add(parent)
      parent = assets.get(parent)?.parent
    }
    const detail = [...path].reverse().map(id => assets.get(id)?.name).join(' / ')
    rows.push({ kind, id: a.id, name: a.name, detail: detail || '项目根目录' })
  }
  return rows
}

function DocumentTree({ assets, matches, checked, toggle }: {
  assets: Asset[]
  matches?: Choice[]
  checked: Set<string>
  toggle: (id: string) => void
}) {
  const [collapsed, collapse] = useState(new Set<string>())
  const [hiddenResults, hideResult] = useState(new Set<string>())
  const hidden = matches ? hiddenResults : collapsed
  const setHidden = matches ? hideResult : collapse
  const index = useMemo(() => {
    if (!matches) return indexAssets(assets)
    // 搜索仍保留每个匹配文件的完整父目录，避免同名文件混淆。
    const parents = new Map(assets.map(a => [a.id, a.parent]))
    const visible = new Set<string>()
    for (const file of matches) {
      let id: string | undefined = file.id
      while (id && !visible.has(id)) {
        visible.add(id)
        id = parents.get(id)
      }
    }
    return indexAssets(assets.filter(a => visible.has(a.id)))
  }, [assets, matches])

  return (
    <div className="asset-tree room-document-tree" aria-label="项目文件">
      <AssetTree index={index} isOpen={id => !hidden.has(id)}
        buttonProps={folder => ({
          onClick: () => {
            const next = new Set(hidden)
            if (!folder) next.clear()
            else if (!next.delete(folder.id)) next.add(folder.id)
            setHidden(next)
          },
        })}
        checkbox={file => (
          <input type="checkbox" aria-label={file.name} checked={checked.has(file.id)} onChange={() => toggle(file.id)} />
        )} />
      {!index.children.size && <p>{matches ? '未找到匹配的文档' : '还没有项目文件'}</p>}
    </div>
  )
}

type PickerProps = {
  project: Project
  person: (id: string) => string
  limit: number
  space: number
  onInsert: (items: Choice[]) => void
}

export function ReferenceDialog({ project, person, limit, space, onInsert, kind, onClose }:
  PickerProps & { kind: Resource; onClose: () => void }) {
  const [query, search] = useState('')
  const [selected, select] = useState<string[]>([])
  const rows = useMemo(() => referenceChoices(project, kind, person), [project, kind, person])
  const byId = new Map(rows.map(row => [row.id, row]))
  const items = selected.map(id => byId.get(id)).filter((row): row is Choice => !!row)
  const term = query.trim().toLowerCase()
  const shown = useMemo(() => rows.filter(row =>
    !term || [row.name, row.detail].some(s => s?.toLowerCase().includes(term))), [rows, term])
  const checked = new Set(selected)
  const toggle = (id: string) => select(checked.has(id) ? selected.filter(key => key !== id) : [...selected, id])
  const name = categories[kind]
  const Icon = icons[kind]
  const error = items.length > limit ? '一条消息最多引用 100 项'
    : items.reduce((n, row) => n + row.name.length + 1, 0) > space ? '消息不能超过 6000 个字符' : ''
  return (
    <AppDialog title={'选择' + name} className="room-ref-dialog" onClose={onClose}>
      <div className="ui-form">
        <input type="search" placeholder={'搜索' + name} aria-label={'搜索' + name}
          value={query} onChange={e => search(e.target.value)} />
        {kind === 'file' ? (
          <DocumentTree assets={project.assets ?? []} matches={term ? shown : undefined} checked={checked} toggle={toggle} />
        ) : (
          <div className="room-ref-list" style={{ height: Math.max(136, Math.min(320, rows.length * 64)) }}>
            {shown.map(row => (
              <label key={row.id} title={[row.name, row.detail].join(' · ')}>
                <input type="checkbox" checked={checked.has(row.id)} onChange={() => toggle(row.id)} />
                <Icon size={18} aria-hidden="true" />
                <span>{row.name}<small>{row.detail}</small></span>
              </label>
            ))}
            {!shown.length && <p>{term ? '未找到匹配的' + name : '当前项目暂无' + name}</p>}
          </div>
        )}
        {error && <div role="alert">{error}</div>}
        <footer>
          <small aria-live="polite">已选 {items.length} 项</small>
          <button onClick={onClose}>取消</button>
          <button className="ink-btn" disabled={!items.length || !!error} onClick={() => onInsert(items)}>插入</button>
        </footer>
      </div>
    </AppDialog>
  )
}

export function ReferenceTools({ disabled, choose }: { disabled: boolean; choose: (kind: Resource) => void }) {
  return (
    <div className="room-ref-tools">
      {(['plan', 'task', 'file'] as const).map(type => {
        const Icon = icons[type]
        return <button key={type} disabled={disabled} aria-haspopup="dialog" title={'引用' + categories[type]}
          onMouseDown={e => e.preventDefault()} onClick={() => choose(type)}>
          <Icon size={16} />{categories[type]}
        </button>
      })}
    </div>
  )
}

// Ordinary drafts from older versions are plain text.
export function loadDraft(value: string): Draft {
  if (value.startsWith('room-v2:')) {
    try {
      const data = JSON.parse(value.slice(8))
      if (typeof data.body === 'string' && Array.isArray(data.refs)) return data
    } catch { /* keep the original text */ }
  }
  return { body: value, refs: [] }
}

// Bound the edit by the caret so identical names on either side keep their own IDs.
export function adjustRefs(old: string, next: string, caret: number, refs: RoomRef[]) {
  if (!refs.length) return []
  const delta = next.length - old.length
  let start = 0
  while (start < caret && start < caret - delta && start < old.length && old[start] === next[start]) start++
  let end = old.length
  while (end > start && end + delta > caret && old[end - 1] === next[end + delta - 1]) end--
  return shiftRefs(refs, start, end, delta)
}

export function shiftRefs(refs: RoomRef[], start: number, end: number, delta: number) {
  return refs.filter(r => r.end <= start || r.start >= end).map(r => r.end <= start ? r :
    { ...r, start: r.start + delta, end: r.end + delta })
}

export function outgoingText(value: string, refs: RoomRef[], members: Map<string, string>, me?: string) {
  const offset = value.length - value.trimStart().length
  const body = value.trim()
  const mentions = new Set<string>()
  let plain = ''
  let cursor = 0
  for (const r of refs) {
    if (r.kind === 'member') mentions.add(r.id)
    plain += value.slice(cursor, r.start) + ' '
    cursor = r.end
  }
  // Also support manually typed member names, excluding all structured labels.
  const parts = (plain + value.slice(cursor)).split('@').slice(1)
  for (const [id, name] of members) {
    if (id !== me && parts.some(part => part.startsWith(name) &&
        (!part[name.length] || /[\s，。！？、,!?]/.test(part[name.length])))) mentions.add(id)
  }
  return {
    body, mentions: [...mentions],
    refs: refs.map(r => ({ ...r, start: r.start - offset, end: r.end - offset })),
  }
}

export function ReferenceText({ body, refs, onOpen }: {
  body: string
  refs?: RoomRef[] | null
  onOpen?: (ref: RoomRef) => void
}) {
  if (!refs?.length) return body
  const parts = []
  let cursor = 0
  for (const ref of refs) {
    if (ref.start < cursor || ref.end > body.length || ref.end <= ref.start) continue
    const text = body.slice(ref.start, ref.end)
    parts.push(body.slice(cursor, ref.start))
    if (!onOpen) parts.push(<mark key={ref.start}>{text}</mark>)
    else if (ref.kind === 'all') parts.push(<span key={ref.start} className="room-all">{text}</span>)
    else {
      const Icon = icons[ref.kind]
      const label = '查看' + categories[ref.kind] + ' ' + text.replace(/^@/, '')
      parts.push(Icon ? (
        <button key={ref.start} className="room-link" title={label} aria-label={label} onClick={() => onOpen(ref)}>
          {ref.kind !== 'member' && <Icon size={14} aria-hidden="true" />}{text}
        </button>
      ) : text)
    }
    cursor = ref.end
  }
  parts.push(body.slice(cursor))
  return parts
}
