import { readFile, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type { BrainstormSession } from '../shared/models/brainstorm_session'
import { assertWorkBase, type WorkData } from './work_node'

// Historical records have no content ID. Only use one matching, locally committed source.
export async function readMinutes(
  base: string,
  space: number,
  project: WorkData,
  id: unknown,
  meetings: BrainstormSession[],
) {
  const asset = (project.assets as WorkData[]).find((a) => a.id === id)
  const matches = meetings.filter(
    (m) =>
      m.projectId === project.id &&
      m.committedKbPath &&
      asset?.name === '头脑风暴纪要 · ' + m.title &&
      asset.mime === 'text/markdown' &&
      Math.abs(Date.parse(m.updatedAt) - Number(asset.updatedAt)) < 1000,
  )
  if (matches.length !== 1) throw Error('仅登记了文件信息，未找到可唯一关联的正文。请联系负责人上传原件。')
  const path = matches[0].committedKbPath!
  const cloud = /^cloud:\/\/([\da-f-]{36})\/(.+\.md)$/i.exec(path)
  if (cloud) {
    assertWorkBase(base)
    const get = async (suffix: string) => {
      const response = await fetch(
        base.replace(/\/+$/, '') + '/api/agent/employees/' + cloud[1] + '/knowledge' + suffix,
        {
          headers: { 'x-workspace-id': String(space) },
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        },
      )
      if (!response.ok) throw Error('云端知识库原件不可用')
      return response.json()
    }
    const list = (await get('')) as { documents: { id: string; path: string }[] }
    const doc = list.documents.find((d) => d.path === cloud[2])
    if (!doc) throw Error('云端知识库中未找到这份纪要')
    const result = (await get('/documents/' + encodeURIComponent(doc.id))) as { content: string }
    return result.content
  }
  if (!isAbsolute(path) || !/\.md$/i.test(path) || path.startsWith('\\\\')) throw Error('无效的纪要路径')
  const info = await stat(path).catch(() => null)
  if (!info?.isFile() || info.size > 10 * 1024 * 1024) throw Error('本机知识库原件不存在或超过 10 MB')
  return readFile(path, 'utf8')
}
