export const directoryNames = {
  root: '项目根目录',
  work: '项目工作目录',
  documents: '本机资料',
  room: '对话的文件存储目录',
  outputs: '交付成果',
  templates: '文档模板',
  ai: 'AI 能力',
  cache: '临时文件',
} as const

export type Folder = keyof typeof directoryNames
export type LocalPaths = Record<Folder, string>
export type PathInput = Partial<LocalPaths>
export const localKinds = { experts: '专家', skills: 'Skill', rules: '项目规则', memory: '项目记忆' } as const
export type LocalKind = keyof typeof localKinds
export type LocalItem = {
  name: string
  kind: LocalKind
  enabled: boolean
  revision: string
}
export type LocalWorkspace = {
  paths: LocalPaths
  overrides: PathInput
  suggestedRoot: string
  configured: boolean
  items: LocalItem[]
  defaultExpert?: string
  cloudExpert?: string
}
export type LocalAction =
  | { op: 'roomDirectory'; path?: string }
  | { op: 'configure'; paths: PathInput }
  | { op: 'reset' }
  | { op: 'default'; expert?: string; cloudExpert?: string }
  | { op: 'save'; kind: LocalKind; name: string; content: string; enabled: boolean; revision?: string }
  | { op: 'delete'; kind: LocalKind; name: string; revision: string }

export type WorkspaceDetails = Omit<LocalWorkspace, 'items'> & {
  items: (LocalItem & { content: string })[]
  warnings: string[]
  missing: string[]
}

export function directoryDefaults(root: string, overrides: PathInput): LocalPaths {
  const sep = root.includes('\\') || /^[a-z]:/i.test(root) ? '\\' : '/'
  const child = (parent: string, name: string) => parent.replace(/[\\/]+$/, '') + sep + name
  const ai = overrides.ai || child(root, '.ai')
  return {
    root,
    work: overrides.work || child(root, 'workspace'),
    documents: overrides.documents || child(root, 'documents'),
    room: overrides.room || child(root, 'chat-files'),
    outputs: overrides.outputs || child(root, 'outputs'),
    templates: overrides.templates || child(root, 'templates'),
    ai,
    cache: overrides.cache || child(ai, 'cache'),
  }
}
