import { memo } from 'react'
import { ChevronRight } from 'lucide-react'
import { isWordFile, previewKind } from '@shared/filePreviewKind'
import { fileType, locationLabel } from '../preview/reading'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { decodeHref, encodeHref, localReference, toMarkdownWithLinks } from '@core/file_citation'
import { openDeliveryFile, useAppStore } from '../../stores/app_store'
import { replyBlocks, ReplyContext } from './ReplyBlocks'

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
            if (key === 'href') {
              if (url.startsWith('codex-file:')) return url
              const ref = localReference(url)
              if (ref) return encodeHref(ref.path, ref.line, ref.anchor)
            }
            return defaultUrlTransform(url)
          }}
          components={{
            p: ({ node, children }) => {
              const only = node?.children.length === 1 && node.children[0]
              return (
                <p
                  className={
                    only && only.type === 'element' && only.tagName === 'a' ? 'single-link' : undefined
                  }
                >
                  {children}
                </p>
              )
            },
            input: ({ checked }) => (
              <span role="img" aria-label={checked ? '已勾选' : '未勾选'}>
                {checked ? '☑' : '☐'}
              </span>
            ),
            ...(interactive ? replyBlocks : {}),
            a: ({ node, href, children }) => {
              const cite = href ? decodeHref(href) : null
              if (cite) {
                const { path } = cite
                const word = isWordFile(path)
                const end = node?.position?.end.offset
                const anchor = cite.anchor || (!cite.line && end ? pageAfterLink(path, md.slice(end, end + 32)) : undefined)
                const hasLine = cite.line && /:\d+(-\d+)?$/.test(String(children))
                const location = locationLabel(cite.anchor || (cite.line ? 'L' + cite.line : ''))
                return (
                  <button
                    type="button"
                    className={word ? 'file-link word-link' : 'file-link'}
                    title={path}
                    aria-current={current === path ? 'location' : undefined}
                    onClick={async (event) => {
                      const link = event.currentTarget
                      const opening = !useAppStore.getState().deliveryVisible
                      await openDeliveryFile(activeId, path, cite.line, true, anchor)
                      if (opening && useAppStore.getState().deliveryVisible) {
                        requestAnimationFrame(() => link.scrollIntoView({ block: 'nearest' }))
                      }
                    }}
                  >
                    <FileTypeIcon path={path} />
                    <span>
                      {children}
                      <small aria-hidden="true">{fileType(path)} · {location || (current === path ? '正在阅读' : '在右侧阅读')}</small>
                    </span>
                    {location && !hasLine && <em aria-hidden="true">{location}</em>}
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                )
              }
              return (
                <a href={href} onClick={(e) => e.preventDefault()}>
                  {children}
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
