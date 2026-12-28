import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MarkdownBody } from '../conversation/MarkdownBody'
import { DocumentOutline } from '../preview/DocumentOutline'
import { ReadingContext } from '../preview/reading'

export function MarkdownReader({ text }: { text: string }) {
  const body = useRef<HTMLDivElement>(null)
  const { target, locate } = useContext(ReadingContext)
  const [headings, setHeadings] = useState<HTMLElement[]>([])
  const [current, setCurrent] = useState(-1)
  const items = headings.map((h) => ({ label: h.textContent ?? '', depth: Number(h.tagName[1]) - 1 }))
  function jump(i: number, nodes = headings) {
    const h = nodes[i]
    if (!h || !body.current) return
    body.current.scrollTop += h.getBoundingClientRect().top - body.current.getBoundingClientRect().top - 12
    setCurrent(i)
    locate({ anchor: h.textContent ?? '' })
  }
  useLayoutEffect(() => {
    const nodes = Array.from(body.current!.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'))
    setHeadings(nodes)
    setCurrent(-1)
    locate({})
    const slug = (s: string) => s.toLowerCase().trim().replace(/\s+/g, '-')
    if (target?.anchor) jump(nodes.findIndex((h) => slug(h.textContent ?? '') === slug(target.anchor!)), nodes)
  }, [target, text, locate])
  return (
    <DocumentOutline title="文档目录" items={items} current={current} onSelect={jump}>
      <div ref={body} className="markdown-reader" onScroll={(e) => {
        const top = e.currentTarget.getBoundingClientRect().top
        let i = headings.length - 1
        while (i >= 0 && headings[i].getBoundingClientRect().top > top + 36) i--
        if (i !== current && e.currentTarget.scrollTop + e.currentTarget.clientHeight < e.currentTarget.scrollHeight - 1) {
          setCurrent(i)
          locate({ anchor: headings[i]?.textContent ?? '' })
        }
      }}>
        <MarkdownBody text={text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '') || '_空文件_'} cite={false} />
      </div>
    </DocumentOutline>
  )
}

export function StaticHtml({ text, path }: { text: string; path: string }) {
  const markup = useMemo(() => {
    const template = document.createElement('template')
    template.innerHTML = text
    template.content.querySelectorAll('meta,base,script,iframe,object,embed,link,form[action] input[type=submit]').forEach((el) => el.remove())
    template.content.querySelectorAll('a,area').forEach((el) => {
      el.removeAttribute('href')
      el.removeAttribute('xlink:href')
    })
    return '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'; base-uri \'none\'">' + template.innerHTML
  }, [text])
  return <iframe className="html-preview" title={path} sandbox="" referrerPolicy="no-referrer" srcDoc={markup} />
}
