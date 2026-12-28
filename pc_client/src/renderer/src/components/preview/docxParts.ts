import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped } from 'fflate'
import { SaxesParser } from 'saxes'

const main = 'word/document.xml'
const rels = 'word/_rels/document.xml.rels'
const mb = 1024 * 1024

export type WordIndex = {
  count: number
  outline: { label: string; depth: number; part: number; block: number }[]
}

// DOCX 没有可靠的物理页索引。仅在正文顶层块之间分组，表格和段落始终保持完整。
function indexBody(xml: string) {
  const parser = new SaxesParser()
  const outline: WordIndex['outline'] = []
  const offsets: number[] = []
  let depth = 0
  let start = 0
  let end = 0
  let blocks = 0
  let groupSize = 0
  let level = 0
  let label = ''
  let text = false
  let paragraph = false
  let complex = false
  parser.on('opentag', ({ name, attributes }) => {
    depth++
    if (depth === 2 && name === 'w:body') {
      start = end = parser.position
      offsets.push(start)
    }
    if (!start) return
    if (name === 'w:sectPr' && depth !== 3) complex = true
    if (depth === 3) {
      paragraph = name === 'w:p'
      level = 0
      label = ''
    }
    if (!paragraph) return
    const val = attributes['w:val']
    if (name === 'w:pStyle') level = Number(/^(?:Heading|标题)\s*(\d)$/i.exec(val)?.[1])
    if (name === 'w:outlineLvl') level = Number(val) + 1
    if (name === 'w:t') text = true
  })
  parser.on('text', (value) => {
    if (text && level) label += value
  })
  parser.on('closetag', ({ name }) => {
    if (name === 'w:t') text = false
    depth--
    if (!start || depth !== 2 || name === 'w:sectPr') return
    if (groupSize >= 100 || (groupSize >= 60 && level >= 1 && level <= 3)) {
      offsets.push(end)
      groupSize = 0
    }
    if (level >= 1 && level <= 9 && label.trim()) {
      outline.push({ label: label.trim(), depth: level - 1, part: offsets.length - 1, block: groupSize })
    }
    blocks++
    groupSize++
    end = parser.position
  })
  parser.write(xml).close()
  if (complex || blocks < 150) return
  offsets.push(end)
  const prefix = xml.slice(0, start)
  const suffix = xml.slice(end)
  return {
    index: { count: offsets.length - 1, outline },
    content: (part: number) => prefix + xml.slice(offsets[part], offsets[part + 1]) + suffix,
  }
}

// 页眉、页脚等部件共用的资源不能随正文图片一起过滤。
function bodyMedia(archive: Unzipped) {
  const media = new Map<string, string[]>()
  if (!archive[rels]) return media
  const parser = new SaxesParser()
  parser.on('opentag', ({ attributes: { Target, Id } }) => {
    if (!Id || !Target?.startsWith('media/')) return
    const path = 'word/' + Target
    media.set(path, [...(media.get(path) ?? []), Id])
  })
  parser.write(strFromU8(archive[rels])).close()
  for (const [name, bytes] of Object.entries(archive)) {
    if (name === rels || !name.endsWith('.rels')) continue
    const refs = strFromU8(bytes)
    for (const path of media.keys()) if (refs.includes(path.slice(5))) media.delete(path)
  }
  return media
}

export function splitDocx(data: Uint8Array) {
  let xmlSize = 0
  let total = 0
  unzipSync(data, {
    filter: (entry) => {
      if (entry.name === main) xmlSize = entry.originalSize
      total += entry.originalSize
      return false
    },
  })
  if (xmlSize < mb || xmlSize > 24 * mb || total > 80 * mb) return
  const archive = unzipSync(data, { filter: ({ name }) => !name.startsWith('word/media/') })
  const body = indexBody(strFromU8(archive[main]))
  if (!body) return
  const media = bodyMedia(archive)
  return {
    index: body.index,
    read(part: number) {
      const content = body.content(part)
      const referenced = new Set(Array.from(content.matchAll(/=\s*["']([^"']+)["']/g), (m) => m[1]))
      const images = unzipSync(data, {
        filter: ({ name }) => {
          if (!name.startsWith('word/media/')) return false
          const ids = media.get(name)
          return !ids || ids.some((id) => referenced.has(id))
        },
      })
      return zipSync({ ...archive, ...images, [main]: strToU8(content) }, { level: 0 })
    },
  }
}
