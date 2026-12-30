import { createContext, memo, useContext, useEffect, useState } from 'react'
import { ChevronRight, Image as ImageIcon } from 'lucide-react'
import { extensionOf, isWordFile, mediaTypes, previewKind } from '@shared/filePreviewKind'
import { fileType, locationLabel } from '../preview/reading'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { decodeHref, encodeHref, localReference, toMarkdownWithLinks, webLink } from '@core/file_citation'
import { openDeliveryFile, useAppStore } from '../../stores/app_store'
import { notify } from '../AppDialog'
import { replyBlocks, ReplyContext } from './ReplyBlocks'

const InsideLink = createContext(false)

const Paragraph: Components['p'] = ({ node, children }) => {
  const only = node?.children.length === 1 && node.children[0]
  const link = only && only.type === 'element' && only.tagName === 'a'
  return <p className={link ? 'single-link' : undefined}>{children}</p>
}

const ChatImage: Components['img'] = ({ src, alt }) => {
  const id = useAppStore((s) => s.activeId)
  const path = typeof src === 'string' ? src : ''
  const label = alt || path.split(/[\\/]/).pop() || '图片'
  if (!id || !path) return <span className="image-fallback">{label}（图片不可用）</span>
  return <WorkspaceImage key={id + ':' + path} id={id} path={path} label={label} />
}

async function imageUrl(id: string, path: string) {
  const data = await window.api.readFile(id, path, 'base64')
  return `data:${mediaTypes[extensionOf(path)]};base64,${data}`
}

async function downloadImage(id: string, path: string) {
  try {
    const link = document.createElement('a')
    link.href = await imageUrl(id, path)
    link.download = path.split(/[\\/]/).pop()!
    link.click()
  } catch {
    notify('无法读取图片，请检查原文件是否已移动或删除。')
  }
}

function WorkspaceImage({ id, path, label }: { id: string; path: string; label: string }) {
  const linked = useContext(InsideLink)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    queueMicrotask(async () => {
      if (!active) return
      try {
        const src = await imageUrl(id, path)
        if (active) setUrl(src)
      } catch {
        if (active) setUrl('')
      }
    })
    return () => { active = false }
  }, [id, path])

  if (!url) return <span className="image-fallback">{label}{url === null ? '…' : '（图片加载失败）'}</span>
  const image = <img className="reply-image" src={url} alt={label} onError={() => setUrl('')} />
  if (linked) return image
  return (
    <button type="button" className="image-preview-button" title="在右侧查看原图"
      onClick={() => void openDeliveryFile(id, path, undefined, true)}>
      {image}
    </button>
  )
}

// Citations often place the page number immediately after the file link.
function pageAfterLink(path: string, trailing: string) {
  const match = /^[ \t]*第[ \t]*([1-9]\d{0,4})[ \t]*(页|张)/.exec(trailing)
  if (!match) return
  const kind = previewKind(path)
  if (kind === 'pptx') return 'slide=' + match[1]
  if ((kind === 'pdf' || kind === 'docx') && match[2] === '页') return 'page=' + match[1]
}

export const MarkdownBody = memo(function MarkdownBody({
  text,
  cite = true,
  interactive = false,
  streaming = false,
}: {
  text: string
  cite?: boolean
  interactive?: boolean
  streaming?: boolean
}) {
  const activeId = useAppStore((s) => s.activeId)
  const current = useAppStore((s) => s.deliveryVisible && s.deliveryTab === '交付成果' && s.reading?.snippet == null && s.openDocumentPath)
  const md = cite ? toMarkdownWithLinks(text) : text
  return (
    <ReplyContext.Provider value={{ text: md, streaming }}>
      <div className="md-body">
        <ReactMarkdown
          skipHtml
          remarkPlugins={[remarkGfm]}
          urlTransform={(url, key) => {
            if (key === 'src' && cite) {
              const path = localReference(url)?.path
              return path && !/^[\\/]{2}/.test(path) && previewKind(path) === 'image' ? path : ''
            }
            if (key === 'href') {
              if (url.startsWith('codex-file:')) return url
              const ref = localReference(url)
              if (ref) return encodeHref(ref.path, ref.line, ref.anchor)
            }
            return defaultUrlTransform(url)
          }}
          components={{
            p: Paragraph,
            ...(cite && { img: ChatImage }),
            input: ({ checked }) => (
              <span role="img" aria-label={checked ? '已勾选' : '未勾选'}>
                {checked ? '☑' : '☐'}
              </span>
            ),
            ...(interactive ? replyBlocks : {}),
            a: ({ node, href, children }) => {
              const label = <InsideLink.Provider value>{children}</InsideLink.Provider>
              const url = cite && webLink(href)
              if (url) {
                return (
                  <a className="reply-link" href={url} title={url} target="_blank" rel="noopener noreferrer"
                    onClick={(event) => {
                      if (window.api.browser) return
                      event.preventDefault()
                      void window.api.openWebLink(url).catch(() => notify('无法打开网页，请检查系统默认浏览器。'))
                    }}>
                    {label}
                  </a>
                )
              }
              const ref = href ? decodeHref(href) : null
              if (ref) {
                const { path, line } = ref
                if (cite && activeId && previewKind(path) === 'image' && /^(下载|另存为|保存图片|download\b)/i.test(String(children).trim())) {
                  return (
                    <button type="button" className="reply-link" title={path} onClick={() => void downloadImage(activeId, path)}>
                      <ImageIcon size={14} aria-hidden="true" />{label}
                    </button>
                  )
                }
                const word = isWordFile(path)
                const end = node?.position?.end.offset
                const anchor = ref.anchor || (!line && end ? pageAfterLink(path, md.slice(end, end + 32)) : undefined)
                const hasLine = line && /:\d+(-\d+)?$/.test(String(children))
                const location = locationLabel(ref.anchor || (line ? 'L' + line : ''))
                return (
                  <button
                    type="button"
                    className={word ? 'file-link word-link' : 'file-link'}
                    title={path}
                    aria-current={current === path ? 'location' : undefined}
                    onClick={async (event) => {
                      const link = event.currentTarget
                      const opening = !useAppStore.getState().deliveryVisible
                      await openDeliveryFile(activeId, path, line, true, anchor)
                      if (opening && useAppStore.getState().deliveryVisible) {
                        requestAnimationFrame(() => link.scrollIntoView({ block: 'nearest' }))
                      }
                    }}
                  >
                    <FileTypeIcon path={path} />
                    <span>
                      {label}
                      <small aria-hidden="true">{fileType(path)} · {location || (current === path ? '正在阅读' : '在右侧阅读')}</small>
                    </span>
                    {location && !hasLine && <em aria-hidden="true">{location}</em>}
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                )
              }
              return (
                <a href={href} onClick={(e) => e.preventDefault()}>
                  {label}
                </a>
              )
            },
          }}
        >
          {md}
        </ReactMarkdown>
      </div>
    </ReplyContext.Provider>
  )
})
