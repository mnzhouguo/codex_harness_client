export type PreviewKind =
  | 'markdown'
  | 'html'
  | 'code'
  | 'text'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'pdf'
  | 'image'
  | 'audio'
  | 'video'
  | 'archive'
  | 'unsupported'

const groups: Array<[PreviewKind, string[]]> = [
  ['markdown', ['md', 'markdown']],
  ['html', ['html', 'htm']],
  ['docx', ['doc', 'docx', 'docm', 'dot', 'dotx', 'odt']],
  ['xlsx', ['xls', 'xlsx', 'xlsm', 'xlsb']],
  ['pptx', ['ppt', 'pptx', 'pptm', 'ppsx', 'odp']],
  ['pdf', ['pdf']],
  ['image', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif']],
  ['audio', ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac']],
  ['video', ['mp4', 'webm', 'mov', 'm4v', 'ogv']],
  ['archive', ['zip', '7z', 'rar', 'tar', 'gz', 'msi', 'exe', 'dmg', 'apk']],
  [
    'code',
    [
      'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'py', 'rs', 'go', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cc',
      'cs', 'swift', 'dart', 'sh', 'bash', 'ps1', 'bat', 'cmd', 'css', 'scss', 'less', 'vue', 'sql', 'json',
      'yaml', 'yml', 'toml', 'xml', 'ini', 'cfg', 'php', 'rb', 'lua', 'r', 'scala', 'gradle', 'dockerfile', 'csv',
    ],
  ],
  ['text', ['txt', 'log', 'properties', 'gitignore', 'env']],
]

export function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return name.toLowerCase() === 'dockerfile' ? 'dockerfile' : ''
  return name.slice(dot + 1).toLowerCase()
}

export function previewKind(path: string): PreviewKind {
  const ext = extensionOf(path)
  for (const [kind, extensions] of groups) if (extensions.includes(ext)) return kind
  return ext ? 'unsupported' : 'text'
}

export function isWordFile(path: string) {
  return previewKind(path) === 'docx'
}

export function isBinaryPreview(kind: PreviewKind): boolean {
  return ['docx', 'xlsx', 'pptx', 'pdf', 'image', 'audio', 'video'].includes(kind)
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export const mediaTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  avif: 'image/avif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  aac: 'audio/aac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  ogv: 'video/ogg',
}
