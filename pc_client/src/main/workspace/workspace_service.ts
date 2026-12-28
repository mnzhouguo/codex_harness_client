import { LocalProjects, projectKey } from './local_project'
import { realpath, stat } from 'node:fs/promises'
import { collectDeliveredFiles } from '../../core/file_delivery'
import type { TaskOutput } from '../../shared/models/library'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { FileOpenResolver, localFileHref } from '../../core/file_citation'
import { isBinaryPreview, previewKind } from '../../shared/filePreviewKind'
import type { Conversation } from '../../shared/models/conversation'
import type { RuntimeManager } from '../runtime/runtime_manager'

export type WorkGroup = { name: string; path: string }

function pathKey(path: string): string {
  return path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase()
}

function isDirectory(path: string) {
  try {
    return !!path && isAbsolute(path) && statSync(path).isDirectory()
  } catch {
    return false
  }
}

export class WorkspaceService {
  workDirectory = ''
  groups: WorkGroup[] = []
  openDocumentPath: string | null = null
  openDocumentText = ''
  deliveryError: string | null = null

  private readonly projectRoot: string
  readonly local: LocalProjects
  private unavailableGroups = new Set<string>()

  constructor(
    private runtime: RuntimeManager,
    root: string,
  ) {
    this.projectRoot = resolve(root, 'project-workspaces')
    this.local = new LocalProjects(root)
  }

  ensureProjectDirectory(chat: Conversation, conversations: Conversation[]) {
    const { project, cwd } = chat.environment
    if (!project) return true
    if (isDirectory(cwd)) return !chat.environment.projectDirectory || realpathSync(cwd) === cwd
    const key = projectKey(chat.origin, chat.workspaceId, chat.ownerId, project.projectId)
    const own = join(this.projectRoot, key)
    const config = this.local.get(key)
    if (!cwd && config.configured) {
      chat.environment.cwd = config.paths.work
      chat.environment.projectDirectory = true
      return isDirectory(config.paths.work)
    }
    if (chat.environment.projectDirectory) return false
    // 已执行的对话不能在原目录离线时悄悄切换到另一个目录。
    if (cwd && chat.messages.length && cwd !== own) return false
    const previous = chat.messages.length
      ? undefined
      : conversations.find(
          (c) =>
            c.environment.project?.projectId === project.projectId &&
            !c.environment.projectDirectory &&
            c.environment.cwd !== own &&
            isDirectory(c.environment.cwd),
        )
    const target = previous?.environment.cwd ?? own
    if (target === own) {
      try {
        mkdirSync(own, { recursive: true })
      } catch {
        // 本机目录暂时不可写时，仍允许打开历史对话和手动选择文件夹。
        return false
      }
    }
    chat.environment.cwd = target
    chat.threadId = null
    delete chat.openFilePath
    return true
  }

  load(data: Record<string, unknown>) {
    this.workDirectory = String(data.workDirectory ?? '')
    this.groups = Array.isArray(data.groups)
      ? (data.groups as WorkGroup[]).filter(
          (g) => g && typeof g.path === 'string' && g.path.trim() && typeof g.name === 'string',
        )
      : []
    this.unavailableGroups = new Set(this.groups.filter((g) => !isDirectory(g.path)).map((g) => pathKey(g.path)))
  }

  activate(chat?: Conversation) {
    this.openDocumentPath = null
    this.openDocumentText = ''
    this.deliveryError = null
    if (chat?.openFilePath) this.loadDocument(chat, chat.openFilePath)
  }

  listGroups(conversations: Conversation[], active?: Conversation): WorkGroup[] {
    const groups: WorkGroup[] = []
    const add = (path: string, name?: string) => {
      const trimmed = path.trim()
      const key = pathKey(trimmed)
      if (!trimmed || this.unavailableGroups.has(key) || groups.some((g) => pathKey(g.path) === key)) return
      groups.push({ name: name?.trim() || basename(trimmed) || trimmed, path: trimmed })
    }
    for (const group of this.groups) add(group.path, group.name)
    for (const conv of conversations) {
      const { cwd, project } = conv.environment
      if (project && (conv.environment.projectDirectory || dirname(cwd) === this.projectRoot)) {
        if (conv === active) add(cwd, project.projectTitle)
      } else add(cwd)
    }
    add(this.workDirectory)
    return groups
  }

  private rememberGroup(path: string, name: string): void {
    this.unavailableGroups.delete(pathKey(path))
    if (!this.groups.some((g) => pathKey(g.path) === pathKey(path))) this.groups.push({ name, path })
  }

  selectGroup(chat: Conversation | undefined, path: string): void {
    const target = path.trim()
    if (!isDirectory(target)) throw new Error('该分组目录不存在，请选择本地文件夹')
    this.setWorkDirectory(chat, target, true)
    if (dirname(target) !== this.projectRoot) this.rememberGroup(target, basename(target) || target)
  }

  setWorkDirectory(conv: Conversation | undefined, path: string, fromGroup = false) {
    if (!fromGroup && path && !isDirectory(path)) throw Error('找不到个人工作目录，请选择已有的本机文件夹')
    if (!conv?.environment.project || !fromGroup) this.workDirectory = path
    if (conv?.environment.project && !fromGroup) return
    if (
      conv &&
      conv.messages.length === 0 &&
      !this.runtime.targetFor(conv.id) &&
      pathKey(conv.environment.cwd) !== pathKey(path)
    ) {
      conv.environment = { ...conv.environment, cwd: path, projectDirectory: false }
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

  async outputs(conversations: Conversation[]) {
    const files: TaskOutput[] = []
    for (const chat of conversations) {
      const { cwd } = chat.environment
      if (!cwd || !chat.messages.length) continue
      const outputs = this.local.forChat(chat)?.paths.outputs
      const resolver = new FileOpenResolver(cwd, outputs ? [outputs] : [])
      const candidates = new Map<string, { path: string; changed: boolean }>()
      function add(raw: string, changed: boolean) {
        const path = resolver.resolve(raw)
        if (!path || /[\\/]\.chat-attachments[\\/]/i.test(path)) return
        const key = pathKey(path)
        if (!candidates.has(key)) candidates.set(key, { path, changed })
      }
      for (const file of collectDeliveredFiles(chat.messages, cwd))
        add(file.path, file.source === 'fileChange')
      for (const message of chat.messages) {
        if (message.kind !== 'assistantText') continue
        for (const match of message.text.matchAll(/\]\(([^)\s]+)\)/g)) {
          const link = localFileHref(match[1])
          if (link) add(link, false)
        }
      }
      for (const { path, changed } of candidates.values()) {
        try {
          const actual = await realpath(path)
          if (!resolver.resolve(actual)) continue
          const info = await stat(actual)
          if (!info.isFile()) continue
          // 引用也可能是输入资料，仅收录本次对话期间生成或更新的引用文件。
          if (
            !changed &&
            !(
              info.mtimeMs >= Date.parse(chat.messages[0].createdAt) &&
              Math.floor(info.mtimeMs) <= Date.parse(chat.updatedAt)
            )
          )
            continue
          files.push({ conversation: chat.id, name: basename(path), path, updatedAt: info.mtimeMs })
        } catch {
          // 文件可能已移走或不再可读。
        }
      }
    }
    return files.sort((a, b) => b.updatedAt - a.updatedAt)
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
    const paths = this.local.forChat(conv)?.paths
    const resolver = new FileOpenResolver(conv.environment.cwd.trim(),
      paths ? [paths.documents, paths.templates, paths.outputs] : [])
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

  loadDocument(chat: Conversation, path: string) {
    try {
      const resolved = this.resolveWorkspaceFile(chat, path)
      const kind = previewKind(path)
      // 二进制预览按需读取，避免把整个文件当文本放进每次状态同步。
      this.openDocumentText =
        isBinaryPreview(kind) || kind === 'archive' ? '' : readFileSync(resolved, 'utf8')
      this.openDocumentPath = path
      this.deliveryError = null
      return resolved
    } catch (error) {
      this.openDocumentPath = null
      this.openDocumentText = ''
      this.deliveryError = error instanceof Error ? error.message : String(error)
    }
  }

  openWorkspaceFile(chat: Conversation, path: string) {
    const resolved = this.loadDocument(chat, path)
    chat.openFilePath = this.openDocumentPath ?? undefined
    return resolved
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
