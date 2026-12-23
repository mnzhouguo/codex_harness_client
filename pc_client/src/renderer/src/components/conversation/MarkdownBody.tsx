import { memo } from 'react'
import { ChevronRight } from 'lucide-react'
import { FileTypeIcon, isWordFile } from '../delivery/MarkdownFileIcon'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { decodeHref, toMarkdownWithLinks } from '@core/file_citation'
import { openDeliveryFile, useAppStore } from '../../stores/app_store'

function localFileHref(href: string): string | null {
  if (/^(https?:|mailto:|#)/i.test(href)) return null
  let path = href
  try {
    path = decodeURIComponent(href)
  } catch {
    path = href
  }
  path = path.replace(/^file:\/\//i, '')
  return /\.[A-Za-z][A-Za-z0-9]{0,11}(?::\d+)?$/.test(path) ? path : null
}

export const MarkdownBody = memo(function MarkdownBody({
  text,
  cite = true,
}: {
  text: string
  cite?: boolean
}) {
  const activeId = useAppStore((s) => s.activeId)
  const md = cite ? toMarkdownWithLinks(text) : text
  return (
    <div className="md-body">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => (url.startsWith('codex-file:') ? url : defaultUrlTransform(url))}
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
          a: ({ href, children }) => {
            const cite = href ? decodeHref(href) : null
            const local = !cite && href ? localFileHref(href) : null
            if (cite || local) {
              const path = cite?.path ?? local ?? ''
              const word = isWordFile(path)
              return (
                <button
                  type="button"
                  className={word ? 'file-link word-link' : 'file-link'}
                  title={path}
                  onClick={async (event) => {
                    const link = event.currentTarget
                    const opening = !useAppStore.getState().deliveryVisible
                    await openDeliveryFile(activeId, path, cite?.line, true)
                    if (opening && useAppStore.getState().deliveryVisible) {
                      requestAnimationFrame(() => link.scrollIntoView({ block: 'nearest' }))
                    }
                  }}
                >
                  <FileTypeIcon path={path} />
                  <span>
                    {children}
                    {word && <small aria-hidden="true">Word 文档</small>}
                  </span>
                  {word && <ChevronRight size={16} aria-hidden="true" />}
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
  )
})
