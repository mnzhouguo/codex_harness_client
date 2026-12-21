import { copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

export function archiveChatFiles(
  workspace: string,
  chatId: string,
  sources: string[],
): string[] {
  if (!chatId || chatId === '.' || chatId === '..' || basename(chatId) !== chatId) {
    throw new Error('对话标识无效。')
  }
  const root = join(resolve(workspace), '.chat-attachments', chatId)
  mkdirSync(root, { recursive: true })
  const batch = join(root, `${Date.now()}`)
  mkdirSync(batch, { recursive: true })
  const paths: string[] = []
  try {
    for (const source of sources) {
      const dest = join(batch, basename(source))
      copyFileSync(source, dest)
      paths.push(dest)
    }
    return paths
  } catch (err) {
    rmSync(batch, { recursive: true, force: true })
    throw err
  }
}
