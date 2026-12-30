import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { LocalProjects } from '../src/main/workspace/local_project'
import { saveRoomFile } from '../src/main/project/room_file'

it('isolates project downloads, persists the selected folder and preserves same-name files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'project-rooms-'))
  try {
    const local = new LocalProjects(root)
    const folder = join(root, '资料')
    const previous = local.roomDirectory('a')
    expect(previous).not.toBe(local.roomDirectory('b'))
    expect(previous).toMatch(/chat-files$/)
    local.update('a', { op: 'roomDirectory', path: folder })
    expect(local.get('a').configured).toBe(false)
    const current = new LocalProjects(root).roomDirectory('a')
    expect(current).toBe(folder)
    const files = await Promise.all(
      ['first', 'second'].map((body) => saveRoomFile(current, '图纸.txt', Buffer.from(body).toString('base64'))),
    )
    expect(files.sort()).toEqual([join(folder, '图纸 (1).txt'), join(folder, '图纸.txt')].sort())
    expect((await Promise.all(files.map((file) => readFile(file, 'utf8')))).sort()).toEqual(['first', 'second'])
    for (const name of ['..', '../file', '..\\file', 'D:secret', 'con.txt', 'x.', 'file:stream'])
      await expect(saveRoomFile(current, name, 'YQ==')).rejects.toThrow('附件名称无效')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
