import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Bookmark, File } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { summarizeActivity, type SurfaceBlock, type UserBlock } from '@core/conversation_surface'
import type { TimelineItem } from '@shared/models/message'
import { notify } from '../AppDialog'
import { readQuotes } from '../preview/reading'
import { SkillText } from './SkillTag'
import './turn-navigator.css'

type Props = {
  conversationId?: string | null
  prompts: UserBlock[]
  blocks: SurfaceBlock[]
  listRef: RefObject<HTMLDivElement | null>
}

function previewContent(blocks: SurfaceBlock[], prompt: UserBlock) {
  let text = ''
  const outputs = new Set<string>()
  for (let i = blocks.indexOf(prompt) + 1; i < blocks.length; i++) {
    const row = blocks[i]
    if (row.kind === 'user') break
    if (row.kind === 'receipt') text = row.label
    if (row.kind === 'activity') {
      if (row.type === 'fileChange') for (const item of row.items) for (const path of item.paths) outputs.add(path)
      if (!text) text = summarizeActivity(row)
    }
    if ((row.kind === 'answer' || row.kind === 'commentary') && row.item.text) text = row.item.text
  }
  return { text: text.slice(0, 600), outputs: [...outputs] }
}

export function TurnNavigator({ conversationId, prompts, blocks, listRef }: Props) {
  const marks = useRef<HTMLDivElement>(null)
  const bookmark = useRef<HTMLButtonElement>(null)
  const dragging = useRef<number | null>(null)
  const [current, setCurrent] = useState(prompts.length - 1)
  const [preview, setPreview] = useState<number | null>(null)
  const prompt = preview === null ? null : prompts[preview]
  const content = prompt && previewContent(blocks, prompt)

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
      aria-label="用户消息"
      onMouseLeave={() => setPreview(null)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setPreview(null) }}
      onKeyDown={e => {
        if (e.key !== 'Escape' && e.key !== 'ArrowLeft') return
        if (preview !== null) (marks.current?.children[preview] as HTMLElement)?.focus()
        if (e.key === 'Escape') setPreview(null)
      }}
    >
      <div className="turn-marks" ref={marks} onWheel={() => setPreview(null)}
        onPointerDown={e => {
          if (e.button === 0) dragging.current = e.clientY
        }}
        onPointerMove={e => {
          const rail = e.currentTarget
          if (dragging.current === null || !(e.buttons & 1) || Math.abs(e.clientY - dragging.current) < 3) return
          rail.setPointerCapture(e.pointerId)
          const rect = rail.getBoundingClientRect()
          if (e.clientY < rect.top || e.clientY > rect.bottom) rail.scrollTop += e.clientY < rect.top ? -10 : 10
          const y = Math.max(0, Math.min(rect.height - 1, e.clientY - rect.top))
          setPreview(Math.floor((rail.scrollTop + y) / (rail.scrollHeight / prompts.length)))
        }}
        onPointerUp={e => {
          dragging.current = null
          if (e.currentTarget.hasPointerCapture?.(e.pointerId) && prompt) jump(prompt.item)
        }}
        onPointerCancel={() => { dragging.current = null; setPreview(null) }}
      >
        {prompts.map(({ item }, index) => (
          <button
            type="button"
            key={item.id}
            aria-current={index === current ? 'location' : undefined}
            aria-label={'跳转到用户消息 ' + (index + 1) + (item.bookmarked ? '，已收藏此轮对话' : '')}
            aria-keyshortcuts="ArrowRight"
            data-distance={preview === null ? undefined : Math.abs(index - preview)}
            data-bookmarked={item.bookmarked || undefined}
            tabIndex={index === (preview ?? current) ? 0 : -1}
            onMouseEnter={() => setPreview(index)}
            onFocus={() => setPreview(index)}
            onClick={() => jump(item)}
            onKeyDown={e => {
              if (e.key === 'ArrowRight') {
                e.preventDefault()
                if (preview === index) bookmark.current?.focus()
                else {
                  setPreview(index)
                  requestAnimationFrame(() => {
                    if (document.activeElement === marks.current?.children[index]) bookmark.current?.focus()
                  })
                }
                return
              }
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
              e.preventDefault()
              const next = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
              if (next instanceof HTMLElement) next.focus()
            }}
          />
        ))}
      </div>
      {prompt && content && (
        <div className="turn-preview">
          <button type="button" className="turn-excerpt" onClick={() => jump(prompt.item)}>
            <strong><SkillText text={readQuotes(prompt.label).body.trim() || prompt.item.paths[0]?.split(/[\\/]/).pop() || '附件'} /></strong>
            <div>
              <ReactMarkdown remarkPlugins={[remarkGfm]} allowedElements={['p', 'ul', 'ol', 'li', 'br', 'table', 'thead', 'tbody', 'tr', 'td', 'th']} unwrapDisallowed skipHtml>
                {content.text}
              </ReactMarkdown>
            </div>
            {content.outputs.length > 0 && <small>
              <File size={13} /><span>{content.outputs[0].split(/[\\/]/).pop()}</span>
              {content.outputs.length > 1 && '+' + (content.outputs.length - 1)}
            </small>}
          </button>
          <button
            type="button"
            ref={bookmark}
            className="turn-bookmark"
            title={prompt.item.bookmarked ? '移除收藏' : '收藏此轮对话'}
            aria-pressed={!!prompt.item.bookmarked}
            onClick={() => void window.api.saveSettings({
              conversationId,
              bookmark: { message: prompt.item.id, value: !prompt.item.bookmarked },
            }).catch(e => notify(String(e)))}
          >
            <Bookmark size={16} strokeWidth={1.5} fill={prompt.item.bookmarked ? 'currentColor' : 'none'} />
          </button>
        </div>
      )}
    </nav>
  )
}
