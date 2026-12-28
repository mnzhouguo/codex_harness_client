import type { AppSnapshot } from '@shared/app_snapshot'
import { previewKind } from '@shared/filePreviewKind'
import { assetKey, outputKey, type TaskOutput } from '@shared/models/library'
import type { Project } from '@shared/models/project'
import type { Asset } from '@shared/models/project_asset'
import { assetName } from '../work/AssetDocument'

export type Entry = {
  key: string
  name: string
  owner: string
  location: string
  updatedAt: number
  asset?: Asset
  project?: Project
  output?: TaskOutput
}

export const types = [
  '全部类型',
  '文件夹',
  'Markdown',
  'Word',
  '表格',
  '演示文稿',
  'PDF',
  '网页',
  '图片',
  '音视频',
  '其他',
]

export function fileType(row: Entry) {
  if (row.asset?.kind === 'folder') return '文件夹'
  if (/\.csv$/i.test(row.name)) return '表格'
  const labels: Record<string, string> = {
    markdown: 'Markdown',
    docx: 'Word',
    xlsx: '表格',
    pptx: '演示文稿',
    pdf: 'PDF',
    html: '网页',
    image: '图片',
    audio: '音视频',
    video: '音视频',
  }
  return labels[previewKind(row.name)] ?? '其他'
}

export function entries(
  { work, personal, conversations }: Pick<AppSnapshot, 'work' | 'personal' | 'conversations'>,
  outputs: TaskOutput[],
) {
  const people = new Map(work.people?.map((p) => [p.id, p.fullName || p.name]))
  const me = people.get(work.me ?? '') || work.account?.name || '我'
  const rows: Entry[] = []
  function addAssets(assets: Asset[], project?: Project) {
    const folders = new Map(assets.filter((a) => a.kind === 'folder').map((a) => [a.id, a.name]))
    for (const asset of assets) {
      rows.push({
        key: assetKey(project?.id ?? null, asset.id),
        name: assetName(asset),
        owner: project ? people.get(project.owner ?? '') || project.owner || '—' : me,
        location: [project?.title ?? '我的资料', folders.get(asset.parent ?? '')].filter(Boolean).join(' / '),
        updatedAt: asset.updatedAt,
        asset,
        project,
      })
    }
  }
  addAssets(personal?.assets ?? [])
  for (const project of work.projects ?? []) addAssets(project.assets ?? [], project)
  const chats = new Map(conversations.map((c) => [c.id, c.title]))
  for (const output of outputs) {
    const location = chats.get(output.conversation)
    if (location === undefined) continue
    rows.push({
      key: outputKey(output.conversation, output.path),
      name: output.name,
      location: location || '未命名对话',
      owner: me,
      updatedAt: output.updatedAt,
      output,
    })
  }
  return rows
}

export function canEdit(project: Project | undefined, me?: string) {
  return !project || (project.phase !== 'archived' && (project.canManage ?? project.owner === me))
}

export function timeLabel(value: number, task: boolean) {
  const date = new Date(value)
  if (task) return date.toLocaleDateString('zh-CN')
  const minutes = Math.floor((Date.now() - value) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return minutes + ' 分钟前'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' 小时前'
  return date.toLocaleString('zh-CN', { dateStyle: 'long', timeStyle: 'short', hour12: false })
}
