import { createContext } from 'react'
import { extensionOf, previewKind } from '@shared/filePreviewKind'

export type Position = { anchor?: string; excerpt?: string }
export const ReadingContext = createContext<{
  storage?: string
  target?: { anchor?: string }
  locate: (next: Position) => void
}>({ locate: () => {} })

export function fileType(path: string) {
  const kind = previewKind(path)
  const titles: Partial<Record<typeof kind, string>> = {
    docx: 'Word 文档', pptx: '演示文稿', xlsx: '电子表格', pdf: 'PDF 文档',
    markdown: 'Markdown 文档', html: 'HTML 网页', text: '文本文件',
    code: extensionOf(path).toUpperCase() + (extensionOf(path) === 'json' ? ' 数据' : ' 代码'),
  }
  return titles[kind] ?? '文件'
}

export function locationLabel(anchor?: string) {
  if (!anchor) return ''
  if (/^page=\d+$/i.test(anchor)) return '第 ' + anchor.slice(5) + ' 页'
  if (/^slide=\d+$/i.test(anchor)) return '第 ' + anchor.slice(6) + ' 张'
  if (/^L\d+(-L\d+)?$/i.test(anchor)) return '第 ' + anchor.slice(1).replace('-L', '–') + ' 行'
  return anchor
}

export function formatQuote(path: string, { anchor, excerpt }: Position, snippet?: string) {
  const text = (excerpt || snippet || '').trim()
  const title = (snippet != null ? '引用片段' : '引用文件') + '「' + path +
    (anchor ? '#' + anchor.replace(/[\r\n]/g, ' ') : '') + '」'
  const clipped = text.length > 1600 ? text.slice(0, 1600) + '…（节选）' : text
  return title + (clipped ? '\n> ' + clipped.replace(/\r?\n/g, '\n> ') : '')
}

export function readQuotes(text: string) {
  const quotes = []
  let body = text
  while (body.startsWith('引用')) {
    const result = /^引用(文件|片段)「([^\n]+)」((?:\n> [^\n]*)*)(?:\n\n|$)/.exec(body)
    if (!result) break
    const [, type, ref, excerpt] = result
    const split = ref.search(/\.[a-z0-9]{1,12}#/i)
    const index = split < 0 ? ref.length : ref.indexOf('#', split)
    quotes.push({
      path: ref.slice(0, index),
      anchor: ref.slice(index + 1),
      snippet: type === '片段',
      excerpt: excerpt.slice(3).replaceAll('\n> ', '\n'),
    })
    body = body.slice(result[0].length)
  }
  return { quotes, body }
}
