import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import type { AppStore } from '../app_store'
import { extensionOf } from '../../shared/filePreviewKind'

export const formats = ['pdf','docx','pptx','xlsx','txt','md','png','jpg','jpeg','webp']
const maxBytes = 32 * 1024 * 1024
export type ShareDocument = { name: string; source: string; read(): Promise<string> }

export function localDocument(path: string): ShareDocument {
  const name = basename(path)
  return { name, source: '本机导入', async read() {
    const file = await stat(path)
    if (!formats.includes(extensionOf(name)) || !file.isFile() || !file.size || file.size > maxBytes)
      throw Error('请使用 32 MB 以内的非空文档')
    return readFile(path, 'base64')
  }}
}

export function projectDocuments(store: AppStore, scope: string, project: string): ShareDocument[] {
  const { projects } = store
  if (projects.scope !== scope) return []
  const assets = projects.work.projects?.find(p => p.id === project)?.assets ?? []
  return assets.filter(a => a.kind === 'file' && a.size <= maxBytes && formats.includes(extensionOf(a.name)))
    .sort((a,b) => b.updatedAt - a.updatedAt)
    .map(a => ({
      name: a.name, source: assets.find(parent => parent.id === a.parent)?.name || '项目资产',
      async read() {
        if (projects.scope !== scope) throw Error('项目身份已变化')
        const file:Record<string,unknown> = await projects.request({ op:'asset_read', project, id:a.id, scope })
        if (projects.scope !== scope || typeof file.data !== 'string' || !file.data ||
            (a.version != null && file.version !== a.version)) throw Error('文档已变化，请刷新后重试')
        return file.data
      },
    }))
}
