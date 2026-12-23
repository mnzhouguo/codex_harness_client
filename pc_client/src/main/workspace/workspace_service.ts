import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { FileOpenResolver } from '../../core/file_citation'
import { isBinaryPreview, previewKind } from '../../shared/filePreviewKind'
import type { Conversation } from '../../shared/models/conversation'
import type { RuntimeManager } from '../runtime/runtime_manager'

export type WorkGroup = { name: string; path: string }

function pathKey(path: string): string {
  return path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase()
}

export class WorkspaceService {
  workDirectory = ''
  groups: WorkGroup[] = []
  openDocumentPath: string | null = null
  openDocumentText = ''
  deliveryError: string | null = null

  constructor(private runtime: RuntimeManager) {}

  load(data: Record<string, unknown>) {
    this.workDirectory = String(data.workDirectory ?? '')
    this.groups = Array.isArray(data.groups)
      ? (data.groups as WorkGroup[]).filter(
          (g) => g && typeof g.path === 'string' && g.path.trim() && typeof g.name === 'string',
        )
      : []
  }

  activate(chat?: Conversation) {
    this.openDocumentPath = null
    this.openDocumentText = ''
    this.deliveryError = null
    if (chat?.openFilePath) this.loadDocument(chat, chat.openFilePath)
  }

  listGroups(conversations: Conversation[]): WorkGroup[] {
    const groups: WorkGroup[] = []
    const add = (path: string, name?: string) => {
      const trimmed = path.trim()
      if (!trimmed || groups.some((g) => pathKey(g.path) === pathKey(trimmed))) return
      groups.push({ name: name?.trim() || basename(trimmed) || trimmed, path: trimmed })
    }
    for (const group of this.groups) add(group.path, group.name)
    for (const conv of conversations) add(conv.environment.cwd)
    add(this.workDirectory)
    return groups
  }

  private rememberGroup(path: string, name: string): void {
    if (!this.groups.some((g) => pathKey(g.path) === pathKey(path))) this.groups.push({ name, path })
  }

  selectGroup(chat: Conversation | undefined, path: string): void {
    const target = path.trim()
    if (!existsSync(target) || !statSync(target).isDirectory()) throw new Error('分组工作目录不存在')
    this.setWorkDirectory(chat, target, true)
    this.rememberGroup(target, basename(target) || target)
  }

  setWorkDirectory(conv: Conversation | undefined, path: string, fromGroup = false) {
    if (!conv?.environment.project || !fromGroup) this.workDirectory = path
    if (conv?.environment.project && !fromGroup) return
    if (
      conv &&
      conv.messages.length === 0 &&
      !this.runtime.targetFor(conv.id) &&
      pathKey(conv.environment.cwd) !== pathKey(path)
    ) {
      conv.environment = { ...conv.environment, cwd: path }
      delete conv.openFilePath
      this.activate(conv)
      conv.threadId = null
    }
  }

  createGroup(chat: Conversation | undefined, name: string, parent: string): void {
    const groupName = name.trim()
    if (!groupName) throw new Error('请输入分组名称')
    if (
      /[<>:"/\\|?*]/.test(groupName) ||
      groupName === '.' ||
      groupName === '..' ||
      /[. ]$/.test(groupName)
    ) {
      throw new Error('分组名称包含不能用于文件夹的字符')
    }
    const location = parent.trim()
    if (!location || !isAbsolute(location) || !existsSync(location) || !statSync(location).isDirectory()) {
      throw new Error('保存位置不存在')
    }
    const target = join(location, groupName)
    if (existsSync(target) && !statSync(target).isDirectory()) throw new Error('同名文件已存在')
    mkdirSync(target, { recursive: true })
    this.setWorkDirectory(chat, target, true)
    this.rememberGroup(target, groupName)
  }

  listFiles(chat: Conversation, path: string) {
    if (!chat?.environment.cwd) throw Error('请先选择工作目录')
    const dir = path ? this.resolveWorkspaceFile(chat, path) : chat.environment.cwd
    return readdirSync(dir, { withFileTypes: true })
      .filter((file) => !file.isSymbolicLink() && !file.name.startsWith('.') && file.name !== 'node_modules')
      .map((file) => ({ name: file.name, directory: file.isDirectory() }))
      .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))
  }

  resolveWorkspaceFile(conv: Conversation, path: string): string {
    if (!conv || !conv.environment.cwd.trim()) throw new Error('请先设置工作目录')
    const resolver = new FileOpenResolver(conv.environment.cwd.trim())
    const resolved = resolver.resolve(path, (p) => {
      try {
        return existsSync(p) ? realpathSync(p) : p
      } catch {
        return null
      }
    })
    if (!resolved) throw new Error('路径超出工作目录')
    if (!existsSync(resolved)) {
      throw new Error(
        `PathNotFoundException: Cannot open file, path = '${resolved}' (OS Error: 系统找不到指定的文件。, errno = 2)`,
      )
    }
    return resolved
  }

  readWorkspaceFile(chat: Conversation, path: string): string {
    return readFileSync(this.resolveWorkspaceFile(chat, path), 'utf8')
  }

  readWorkspaceFileBase64(chat: Conversation, path: string): string {
    return readFileSync(this.resolveWorkspaceFile(chat, path)).toString('base64')
  }

  loadDocument(chat: Conversation, path: string): void {
    try {
      const resolved = this.resolveWorkspaceFile(chat, path)
      const kind = previewKind(path)
      // 二进制预览按需读取，避免把整个文件当文本放进每次状态同步。
      this.openDocumentText =
        isBinaryPreview(kind) || kind === 'archive' ? '' : readFileSync(resolved, 'utf8')
      this.openDocumentPath = path
      this.deliveryError = null
    } catch (error) {
      this.openDocumentPath = null
      this.openDocumentText = ''
      this.deliveryError = error instanceof Error ? error.message : String(error)
    }
  }

  openWorkspaceFile(chat: Conversation, path: string) {
    this.loadDocument(chat, path)
    chat.openFilePath = this.openDocumentPath ?? undefined
  }

  saveFile(chat: Conversation, path: string, contents: string) {
    const file = this.resolveWorkspaceFile(chat, path)
    if (this.runtime.busy(file)) throw new Error('工作目录正在执行任务，请稍后再保存')
    if (
      !this.openDocumentPath ||
      file !== this.resolveWorkspaceFile(chat, this.openDocumentPath) ||
      readFileSync(file, 'utf8') !== this.openDocumentText
    )
      throw Error('文件已被其他操作修改，请复制保留草稿，重新打开并核对差异后保存')
    writeFileSync(file, contents, 'utf8')
    this.openDocumentText = contents
    return true
  }
}
