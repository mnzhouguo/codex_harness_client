import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, parse, resolve } from 'node:path'
import { LocalStore } from '../../core/local_store'
import type { Conversation } from '../../shared/models/conversation'
import {
  directoryDefaults, directoryNames, localKinds,
  type Folder, type LocalAction, type LocalItem, type LocalKind, type LocalWorkspace, type PathInput,
} from '../../shared/models/local_workspace'

export function projectKey(origin: string, space: number, owner: string, id: string) {
  return createHash('sha256').update(JSON.stringify([origin, space, owner, id])).digest('hex').slice(0, 24)
}

const kinds = Object.keys(localKinds) as LocalKind[]
const validName = (name: string) => typeof name === 'string' && /^[\p{L}\p{N}_-][\p{L}\p{N} _.-]{0,59}$/u.test(name) &&
  !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)

function ensure(path: string) {
  if (!isAbsolute(path) || parse(resolve(path)).root === resolve(path) ||
      (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(path))) throw Error('请选择本机磁盘下的绝对目录')
  mkdirSync(path, { recursive: true })
  return realpathSync(path)
}

function configure(input: PathInput, suggestedRoot: string, old: LocalWorkspace): LocalWorkspace {
  const overrides: PathInput = {}
  for (const key of Object.keys(directoryNames) as Folder[]) {
    const value = input[key]?.trim()
    if (value) overrides[key] = ensure(value)
  }
  const paths = directoryDefaults(overrides.root || suggestedRoot, overrides)
  for (const path of Object.values(paths)) {
    if (ensure(path) !== path) throw Error('默认目录不能是链接，请直接指定实际目录')
  }
  for (const kind of kinds) ensureSubdir(join(paths.ai, kind))
  const items = old.configured && paths.ai === old.paths.ai
    ? old.items.filter(i => existsSync(itemPath(paths.ai, i.kind, i.name))) : []
  const defaultExpert = items.some(i => i.kind === 'experts' && i.name === old.defaultExpert)
    ? old.defaultExpert : undefined
  return { configured: true, overrides, paths, suggestedRoot, items, defaultExpert, cloudExpert: old.cloudExpert }
}

function ensureSubdir(path: string) {
  mkdirSync(path, { recursive: true })
  if (realpathSync(path) !== path) throw Error('AI 能力目录不能包含链接')
}

function itemPath(ai: string, kind: LocalKind, name: string) {
  if (!kinds.includes(kind) || !validName(name)) throw Error('名称须以文字、数字、下划线或短横线开头，最多 60 字')
  return kind === 'skills' ? join(ai, kind, name, 'SKILL.md') : join(ai, kind, name + '.md')
}

function readItem(file: string) {
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync(file) !== file || stat.size > 32768)
    throw Error('仅支持不超过 32 KB 的普通 Markdown 文件')
  const content = readFileSync(file, 'utf8')
  return { content, revision: createHash('sha256').update(content).digest('hex') }
}

function matches(item: LocalItem, kind: LocalKind, name: string) {
  return item.kind === kind && item.name === name
}

export class LocalProjects {
  private cache = new Map<string, LocalWorkspace>()
  constructor(private root: string) {}

  private store(key: string) {
    return new LocalStore(join(this.root, 'project-settings', key + '.json'))
  }

  get(key: string): LocalWorkspace {
    const cached = this.cache.get(key)
    if (cached) return cached
    const saved = this.store(key).read()
    const suggestedRoot = join(this.root, 'project-workspaces', key)
    const data: LocalWorkspace = saved ? JSON.parse(saved) : {
      configured: false, suggestedRoot, overrides: {}, paths: directoryDefaults(suggestedRoot, {}), items: [],
    }
    data.paths.room ??= directoryDefaults(data.paths.root, data.overrides).room
    this.cache.set(key, data)
    return data
  }

  roomDirectory(key: string) {
    const path = this.get(key).paths.room
    if (ensure(path) !== path) throw Error('对话的文件存储目录已变化，请重新设置')
    return path
  }

  forChat(chat?: Conversation) {
    const project = chat?.environment.project
    if (!chat || !project) return
    const data = this.get(projectKey(chat.origin, chat.workspaceId, chat.ownerId, project.projectId))
    if (data.configured) return data
  }

  // 外部拷入或修改的文件只在设置中展示，逐项确认后才能用于模型上下文。
  inspect(key: string) {
    const data = this.get(key)
    const items: (LocalItem & { content: string })[] = []
    const warnings: string[] = []
    if (data.configured) for (const kind of kinds) {
      const dir = join(data.paths.ai, kind)
      if (!existsSync(dir)) continue
      if (realpathSync(dir) !== dir) {
        warnings.push(kind)
        continue
      }
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (kind === 'skills' ? !entry.isDirectory() : !entry.isFile() || !entry.name.endsWith('.md')) continue
        const name = kind === 'skills' ? entry.name : entry.name.slice(0, -3)
        try {
          const file = itemPath(data.paths.ai, kind, name)
          if (!existsSync(file)) continue
          const body = readItem(file)
          const enabled = data.items.some(i => matches(i, kind, name) && i.revision === body.revision)
          items.push({ kind, name, enabled, ...body })
        } catch {
          warnings.push(entry.name)
        }
      }
    }
    const missing = data.items.filter(i => !items.some(entry => matches(entry, i.kind, i.name)))
    return { ...data, items, warnings, missing: missing.map(i => i.name) }
  }

  update(key: string, action: LocalAction) {
    const old = this.get(key)
    let next: LocalWorkspace = { ...old }
    if (action.op === 'roomDirectory') {
      next.overrides = { ...old.overrides }
      if (action.path?.trim()) next.overrides.room = ensure(action.path.trim())
      else delete next.overrides.room
      next.paths = { ...old.paths, room: directoryDefaults(old.paths.root, next.overrides).room }
      if (ensure(next.paths.room) !== next.paths.room) throw Error('请选择实际目录')
    } else if (action.op === 'configure') next = configure(action.paths, old.suggestedRoot, old)
    else if (action.op === 'reset') {
      next = { configured: false, suggestedRoot: old.suggestedRoot, paths: directoryDefaults(old.suggestedRoot, {}), overrides: {}, items: [] }
    } else {
      if (!old.configured) throw Error('请先保存存储目录')
      if (action.op === 'default') {
        if (action.expert && !old.items.some(i => matches(i, 'experts', action.expert!))) throw Error('请选择已启用的专家')
        next.defaultExpert = action.expert || undefined
        next.cloudExpert = action.cloudExpert || undefined
      } else {
        const { kind, name, revision } = action
        const file = itemPath(old.paths.ai, kind, name)
        if (revision ? !existsSync(file) || readItem(file).revision !== revision : existsSync(file))
          throw Error('文件已变更或同名文件已存在，请重新打开项目工作空间')
        next.items = old.items.filter(i => !matches(i, kind, name))
        if (action.op === 'save') {
          if (typeof action.content !== 'string' || !action.content.trim() || Buffer.byteLength(action.content) > 32768)
            throw Error('请填写内容，最大 32 KB')
          ensureSubdir(dirname(file))
          if (revision) new LocalStore(file).write(action.content)
          else writeFileSync(file, action.content, { flag: 'wx' })
          if (action.enabled === true) next.items.push({ name, kind, enabled: true, revision: readItem(file).revision })
        } else if (action.op === 'delete' && revision) unlinkSync(file)
        else throw Error('无效的项目工作空间操作')
        if (kind === 'experts' && old.defaultExpert === name && !next.items.some(i => matches(i, kind, name)))
          next.defaultExpert = undefined
      }
    }
    this.store(key).write(JSON.stringify(next))
    this.cache.set(key, next)
    return next
  }

  context(chat: Conversation, text: string) {
    const data = this.forChat(chat)
    if (!data) return
    const { documents, outputs, templates, cache, ai } = data.paths
    const expert = chat.environment.localExpert
    const skills = new Set([...text.matchAll(/\/本地技能「([^」]+)」/g)].map(m => m[1]))
    const selected = data.items.filter(i => i.kind === 'experts' ? i.name === expert : i.kind !== 'skills' || skills.has(i.name))
    if (expert && !selected.some(i => i.kind === 'experts')) throw Error('本地专家已停用，请重新选择')
    if (selected.filter(i => i.kind === 'skills').length !== skills.size) throw Error('本地 Skill 不可用，请重新选择')
    const resources = selected.map(({ kind, name, revision }) => {
      const file = itemPath(ai, kind, name)
      if (!existsSync(file)) throw Error(name + ' 已移走，请恢复文件或重新保存项目存储目录')
      const body = readItem(file)
      if (body.revision !== revision)
        throw Error(name + ' 已在外部更改，请在项目工作空间中重新确认')
      return { type: localKinds[kind], name, content: body.content }
    })
    return { 本机资料: documents, 文档模板: templates, 交付成果: outputs, 临时文件: cache,
      使用偏好: '生成交付文档时默认保存到交付成果目录，回复中使用完整路径引用文件。', resources }
  }
}
