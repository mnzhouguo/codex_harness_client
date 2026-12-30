import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Bookmark } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import type { TimelineItem } from '@shared/models/message'
import { notify } from '../AppDialog'
import { readQuotes } from '../preview/reading'
import './turn-navigator.css'

type Props = {
  conversationId?: string | null
  prompts: TimelineItem[]
  messages: TimelineItem[]
  listRef: RefObject<HTMLDivElement | null>
}

function previewText(messages: TimelineItem[], prompt: TimelineItem) {
  let text = ''
  for (let i = messages.indexOf(prompt) + 1; i < messages.length; i++) {
    const item = messages[i]
    if (item.kind === 'userText') break
    if (item.kind === 'assistantText' && item.text) text = item.text
  }
  return text.slice(0, 400)
}

export function TurnNavigator({ conversationId, prompts, messages, listRef }: Props) {
  const marks = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(prompts.length - 1)
  const [preview, setPreview] = useState<number | null>(null)
  const prompt = preview === null ? null : prompts[preview]

  useLayoutEffect(() => {
    const list = listRef.current
    const rail = marks.current
    if (!list || !rail) return
    const turns = list.querySelectorAll<HTMLElement>('.user-turn')
    const track = () => {
      let index = turns.length - 1
      if (list.scrollTop + list.clientHeight < list.scrollHeight - 1) {
        while (index > 0 && turns[index].offsetTop > list.scrollTop + 64) index--
      }
      setCurrent(index)
      const mark = rail.children[index] as HTMLElement | undefined
      if (!mark || rail.matches(':hover, :focus-within')) return
      if (mark.offsetTop < rail.scrollTop || mark.offsetTop + mark.offsetHeight > rail.scrollTop + rail.clientHeight)
        rail.scrollTop = mark.offsetTop - rail.clientHeight / 2
    }
    track()
    list.addEventListener('scroll', track)
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(track) : null
    if (list.firstElementChild) observer?.observe(list.firstElementChild)
    observer?.observe(list)
    observer?.observe(rail)
    return () => {
      list.removeEventListener('scroll', track)
      observer?.disconnect()
    }
  }, [listRef, prompts.length])

  function jump(item: TimelineItem) {
    setPreview(null)
    document.getElementById('msg-' + item.id)?.scrollIntoView({ block: 'start' })
  }

  return (
    <nav
      className="turn-navigator"
      aria-label="快速定位对话"
      onMouseLeave={() => setPreview(null)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setPreview(null) }}
      onKeyDown={e => { if (e.key === 'Escape') setPreview(null) }}
    >
      <div className="turn-marks" ref={marks} onWheel={() => setPreview(null)}>
        {prompts.map((item, index) => (
          <button
            type="button"
            key={item.id}
            aria-current={index === current ? 'location' : undefined}
            aria-label={'定位第 ' + (index + 1) + ' 轮对话' + (item.bookmarked ? '，已加书签' : '')}
            data-distance={preview === null ? undefined : Math.abs(index - preview)}
            data-bookmarked={item.bookmarked || undefined}
            tabIndex={index === (preview ?? current) ? 0 : -1}
            onMouseEnter={() => setPreview(index)}
            onFocus={() => setPreview(index)}
            onClick={() => jump(item)}
            onKeyDown={e => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
              e.preventDefault()
              const next = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
              if (next instanceof HTMLElement) next.focus()
            }}
          />
        ))}
      </div>
      {prompt && (
        <div className="turn-preview">
          <button type="button" className="turn-excerpt" onClick={() => jump(prompt)}>
            <strong>{readQuotes(prompt.text).body.trim() || prompt.paths[0]?.split(/[\\/]/).pop() || '附件'}</strong>
            <div>
              <ReactMarkdown allowedElements={['p', 'ul', 'ol', 'li', 'br']} unwrapDisallowed skipHtml>
                {previewText(messages, prompt)}
              </ReactMarkdown>
            </div>
          </button>
          <button
            type="button"
            className="turn-bookmark"
            title={prompt.bookmarked ? '移除书签' : '添加书签'}
            aria-pressed={!!prompt.bookmarked}
            onClick={() => void window.api.saveSettings({
              conversationId,
              bookmark: { message: prompt.id, value: !prompt.bookmarked },
            }).catch(e => notify(String(e)))}
          >
            <Bookmark size={16} strokeWidth={1.5} fill={prompt.bookmarked ? 'currentColor' : 'none'} />
          </button>
        </div>
      )}
    </nav>
  )
}
