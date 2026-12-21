function basename(path: string): string {
  const n = path.replaceAll('\\', '/')
  const i = n.lastIndexOf('/')
  return i < 0 ? path : n.substring(i + 1)
}

function isAbsolute(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\') || path.startsWith('/')
}

function normalize(path: string): string {
  const win = path.includes('\\') || /^[A-Za-z]:/.test(path)
  const sep = win ? '\\' : '/'
  const parts = path.replaceAll('/', '\\').split('\\')
  const out: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (out.length && out[out.length - 1] !== '..' && !/^[A-Za-z]:$/.test(out[out.length - 1] ?? '')) out.pop()
      else out.push(part)
      continue
    }
    out.push(part)
  }
  if (win && out[0] && /^[A-Za-z]:$/.test(out[0])) return out.join('\\')
  return (path.startsWith('/') && !win ? '/' : '') + out.join(sep)
}

function join(a: string, b: string): string {
  if (!a) return b
  const sep = a.includes('\\') || /^[A-Za-z]:/.test(a) ? '\\' : '/'
  return `${a.replace(/[\\/]+$/, '')}${sep}${b.replace(/^[\\/]+/, '')}`
}

export type FileCitation = {
  path: string
  line?: number
  purpose?: string
  start: number
  end: number
}

export type FileOpenRoute = 'workspacePreview' | 'systemApp' | 'revealOnly'

const citationRe = /:codex-file-citation\{([^}]*)\}/gi
const attrRe = /(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g
const backtickRe = /`((?:[A-Za-z]:)?[^`\n*?"<>|]+\.[A-Za-z][A-Za-z0-9]{0,11}(?::\d+)?)`/g
const bareRe =
  /(?<![`\w])((?:[A-Za-z]:)?(?:[\w.-]+[/\\])+[\w.-]+\.[A-Za-z][A-Za-z0-9]{0,11})(?::(\d+))?/g

function splitLine(raw: string): { path: string; line?: number } {
  const m = /^(.*):(\d+)$/.exec(raw)
  if (!m) return { path: raw }
  return { path: m[1], line: Number.parseInt(m[2], 10) }
}

export function parseCitations(text: string): FileCitation[] {
  const out: FileCitation[] = []
  const covered: Array<[number, number]> = []
  for (const match of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const dest = match[1]
    const start = (match.index ?? 0) + match[0].indexOf(dest)
    covered.push([start, start + dest.length])
  }
  for (const match of text.matchAll(/https?:\/\/[^\s)>\]]+/gi)) {
    const start = match.index ?? 0
    covered.push([start, start + match[0].length])
  }
  const overlaps = (start: number, end: number) =>
    covered.some(([a, b]) => start < b && end > a)

  for (const match of text.matchAll(citationRe)) {
    const attrs: Record<string, string> = {}
    for (const a of (match[1] ?? '').matchAll(attrRe)) {
      attrs[a[1]] = a[2] ?? a[3] ?? a[4] ?? ''
    }
    const path = (attrs.path ?? '').trim()
    if (!path) continue
    const start = match.index ?? 0
    const end = start + match[0].length
    out.push({
      path,
      line: attrs.line ? Number.parseInt(attrs.line, 10) : undefined,
      purpose: attrs.purpose,
      start,
      end,
    })
    covered.push([start, end])
  }

  for (const match of text.matchAll(backtickRe)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    if (overlaps(start, end)) continue
    const split = splitLine(match[1])
    out.push({ path: split.path, line: split.line, start, end })
    covered.push([start, end])
  }

  for (const match of text.matchAll(bareRe)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    if (overlaps(start, end)) continue
    const path = match[1]
    if (path.includes('://')) continue
    out.push({
      path,
      line: match[2] ? Number.parseInt(match[2], 10) : undefined,
      start,
      end,
    })
    covered.push([start, end])
  }

  return out.sort((a, b) => a.start - b.start)
}

export function encodeHref(path: string, line?: number): string {
  const encoded = encodeURIComponent(path)
  return line == null ? `codex-file:${encoded}` : `codex-file:${encoded}?line=${line}`
}

export function decodeHref(href: string): FileCitation | null {
  if (!href.startsWith('codex-file:')) return null
  const raw = href.substring('codex-file:'.length)
  const q = raw.indexOf('?')
  const pathPart = q < 0 ? raw : raw.substring(0, q)
  const query = q < 0 ? '' : raw.substring(q + 1)
  const decoded = decodeURIComponent(pathPart)
  let line: number | undefined
  for (const part of query.split('&')) {
    const [k, v] = part.split('=')
    if (k === 'line') line = Number.parseInt(v, 10)
  }
  if (!decoded) return null
  return { path: decoded, line, start: 0, end: 0 }
}

export function toMarkdownWithLinks(text: string): string {
  const cites = parseCitations(text)
  if (cites.length === 0) return text
  let cursor = 0
  let out = ''
  for (const c of cites) {
    if (c.start < cursor) continue
    out += text.substring(cursor, c.start)
    const name = basename(c.path.replaceAll('\\', '/'))
    const label = c.line == null ? name : `${name}:${c.line}`
    out += `[${label}](${encodeHref(c.path, c.line)})`
    cursor = c.end
  }
  return out + text.substring(cursor)
}

const previewExt = new Set([
  '.md', '.txt', '.json', '.yaml', '.yml', '.toml', '.xml', '.csv',
  '.dart', '.rs', '.py', '.ts', '.tsx', '.js', '.jsx', '.go', '.java',
  '.kt', '.c', '.h', '.cpp', '.hpp', '.cs', '.swift', '.sh', '.ps1',
  '.bat', '.cmd', '.css', '.scss', '.html', '.htm', '.vue', '.sql',
  '.gradle', '.properties', '.ini', '.cfg', '.log', '.gitignore',
])
const inlinePreviewExt = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg',
  '.mp4', '.mp3', '.wav', '.mov',
])
const revealExt = new Set(['.zip', '.7z', '.rar', '.tar', '.gz', '.msi', '.exe', '.dmg', '.apk'])

export class FileOpenResolver {
  constructor(readonly cwd: string) {}

  resolve(rawPath: string, realpath?: (p: string) => string | null): string | null {
    const trimmed = rawPath.trim()
    if (!trimmed) return null
    const abs = isAbsolute(trimmed) ? normalize(trimmed) : normalize(join(this.cwd, trimmed))
    if (!this.cwd.trim()) return abs
    const root = normalize(this.cwd)
    const prefix = root.endsWith('\\') || root.endsWith('/') ? root : `${root}\\`
    const lowerAbs = abs.toLowerCase()
    const lowerRoot = root.toLowerCase()
    if (lowerAbs !== lowerRoot && !lowerAbs.startsWith(prefix.toLowerCase()) && !lowerAbs.startsWith(`${lowerRoot}/`)) {
      return null
    }
    if (realpath) {
      const real = realpath(abs)
      if (!real) return null
      const realNorm = normalize(real).toLowerCase()
      if (realNorm !== lowerRoot && !realNorm.startsWith(prefix.toLowerCase()) && !realNorm.startsWith(`${lowerRoot}/`)) {
        return null
      }
    }
    return abs
  }

  routeFor(absolutePath: string): FileOpenRoute {
    const ext = absolutePath.includes('.')
      ? `.${absolutePath.split('.').pop()!.toLowerCase()}`
      : ''
    if (revealExt.has(ext)) return 'revealOnly'
    if (previewExt.has(ext) || inlinePreviewExt.has(ext) || !ext) return 'workspacePreview'
    const root = normalize(this.cwd).toLowerCase()
    if (this.cwd.trim() && absolutePath.toLowerCase().startsWith(root)) return 'workspacePreview'
    return 'systemApp'
  }
}
