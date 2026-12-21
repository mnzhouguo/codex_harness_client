import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { decodeHref, toMarkdownWithLinks } from '@core/file_citation'
import { useAppStore } from '../../stores/app_store'

function openInDelivery(path: string, line?: number) {
  useAppStore.getState().setDeliveryVisible(true)
  void window.api.openFile(path, line).then((s) => {
    useAppStore.getState().hydrate(s as never)
    const opened = useAppStore.getState().openDocumentPath
    if (opened) window.dispatchEvent(new CustomEvent('file-area-open', { detail: opened }))
  })
}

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

export function MarkdownBody({ text, cite = true }: { text: string; cite?: boolean }) {
  const md = cite ? toMarkdownWithLinks(text) : text
  return (
    <div className="md-body">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => (url.startsWith('codex-file:') ? url : defaultUrlTransform(url))}
        components={{
          a: ({ href, children }) => {
            const cite = href ? decodeHref(href) : null
            const local = !cite && href ? localFileHref(href) : null
            if (cite || local) {
              const path = cite?.path ?? local ?? ''
              return (
                <button
                  type="button"
                  className="file-link"
                  onClick={() => openInDelivery(path, cite?.line)}
                >
                  {children}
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
}
