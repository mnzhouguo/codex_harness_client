import { previewKind } from '../shared/filePreviewKind'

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
  anchor?: string
  start: number
  end: number
}

const citationRe = /:codex-file-citation\{([^}]*)\}/gi
const attrRe = /(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g
const backtickRe = /`((?:[A-Za-z]:)?[^`\n*?"<>|]+\.[A-Za-z][A-Za-z0-9]{0,11}(?::\d+(?:-\d+)?|#[^`\n]+)?)`/g
const bareRe =
  /(?<![`\w])((?:[A-Za-z]:)?(?:[\w.-]+[/\\])+[\w.-]+\.[A-Za-z][A-Za-z0-9]{0,11})(?::(\d+))?/g

function splitLine(raw: string): { path: string; line?: number; anchor?: string } {
  const m = /^(.*):(\d+)(?:-(\d+))?$/.exec(raw)
  if (!m) return { path: raw }
  return { path: m[1], line: Number(m[2]), anchor: m[3] ? 'L' + m[2] + '-L' + m[3] : undefined }
}

function maskFencedCode(text: string) {
  if (!text.includes('```') && !text.includes('~~~')) return text
  // Mask code while preserving offsets, including a fence still arriving over the stream.
  let fence = ''
  return text.replace(/^.*$/gm, line => {
    const marker = /^[ \t>]*(`{3,}|~{3,})(.*)$/.exec(line)
    if (!fence && !marker) return line
    if (marker && !fence) fence = marker[1]
    else if (marker?.[1].startsWith(fence) && !marker[2].trim()) fence = ''
    return ' '.repeat(line.length)
  })
}

export function parseCitations(source: string): FileCitation[] {
  const text = maskFencedCode(source)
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
    const split = match[1].includes('#') ? localReference(match[1]) : splitLine(match[1])
    if (!split) continue
    // Dotted identifiers in API documentation are often field paths, not files.
    if (!split.line && /^[\w$]+(?:\[\d+\]|\.[\w$]+)+$/.test(split.path) && previewKind(split.path) === 'unsupported') continue
    out.push({ ...split, start, end })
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

export function encodeHref(path: string, line?: number, anchor?: string): string {
  const encoded = encodeURIComponent(path)
  const params = new URLSearchParams()
  if (line) params.set('line', String(line))
  if (anchor) params.set('anchor', anchor)
  return 'codex-file:' + encoded + (params.size ? '?' + params : '')
}

export function decodeHref(href: string): FileCitation | null {
  if (!href.startsWith('codex-file:')) return null
  const raw = href.substring('codex-file:'.length)
  const q = raw.indexOf('?')
  const pathPart = q < 0 ? raw : raw.substring(0, q)
  const query = q < 0 ? '' : raw.substring(q + 1)
  let decoded: string
  try {
    decoded = decodeURIComponent(pathPart)
  } catch {
    return null
  }
  const params = new URLSearchParams(query)
  const line = Number(params.get('line')) || undefined
  const anchor = params.get('anchor') || undefined
  if (!decoded) return null
  return { path: decoded, line, anchor, start: 0, end: 0 }
}

export function localFileHref(href: string): string | null {
  return localReference(href)?.path ?? null
}

export function webLink(href: unknown): string | null {
  if (typeof href !== 'string' || !/^https?:\/\//i.test(href)) return null
  const url = URL.parse(href)
  return url && !url.username && !url.password ? url.href : null
}

export function localReference(href: string) {
  if (href.startsWith('#')) return null
  const hash = href.indexOf('#')
  let path = hash < 0 ? href : href.slice(0, hash)
  let anchor = hash < 0 ? '' : href.slice(hash + 1)
  try {
    path = decodeURIComponent(path)
    anchor = decodeURIComponent(anchor)
  } catch {
    return null
  }
  path = path.replace(/^file:\/\/(?=\/|[a-z]:)/i, '').replace(/^\/(?=[a-z]:[\\/])/i, '')
  if (/^[a-z][\w+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)) return null
  const file = splitLine(path)
  if (!/\.[A-Za-z][A-Za-z0-9]{0,11}$/.test(file.path)) return null
  const range = /^L(\d+)(?:-L?(\d+))?$/i.exec(anchor)
  if (!range) return { ...file, anchor: file.anchor || anchor || undefined }
  return { path: file.path, line: Number(range[1]), anchor: range[2] ? 'L' + range[1] + '-L' + range[2] : undefined }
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
    const label = c.line == null ? name : `${name}:${c.anchor?.replaceAll("L", "") || c.line}`
    out += `[${label}](${encodeHref(c.path, c.line, c.anchor)})`
    cursor = c.end
  }
  return out + text.substring(cursor)
}

export class FileOpenResolver {
  constructor(readonly cwd: string, private additionalRoots: string[] = []) {}

  resolve(rawPath: string, realpath?: (p: string) => string | null): string | null {
    const trimmed = rawPath.trim()
    if (!trimmed) return null
    if (isAbsolute(trimmed)) {
      for (const root of this.additionalRoots) {
        const match = new FileOpenResolver(root).resolve(trimmed, realpath)
        if (match) return match
      }
    }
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
}
