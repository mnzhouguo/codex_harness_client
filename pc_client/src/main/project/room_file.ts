import { open, unlink } from 'node:fs/promises'
import { join, parse } from 'node:path'

export async function saveRoomFile(directory: string, name: unknown, data: unknown) {
  if (
    typeof data !== 'string' ||
    typeof name !== 'string' ||
    !name ||
    name.length > 180 ||
    /[<>:"/\\|?*\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)
  )
    throw Error('附件名称无效')
  const file = parse(name)
  const bytes = Buffer.from(data, 'base64')
  for (let i = 0; i < 1000; i++) {
    const path = join(directory, i ? file.name + ' (' + i + ')' + file.ext : name)
    const handle = await open(path, 'wx', 0o600).catch((e) => {
      if (e.code !== 'EEXIST') throw Error('无法保存附件，请检查存储目录')
    })
    if (!handle) continue
    try {
      await handle.writeFile(bytes)
    } catch {
      await handle.close()
      await unlink(path).catch(() => {})
      throw Error('附件写入失败，请检查磁盘空间')
    }
    await handle.close()
    return path
  }
  throw Error('同名文件过多，请整理存储目录')
}
