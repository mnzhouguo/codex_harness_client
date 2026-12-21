import { useLayoutEffect, useRef, useState } from 'react'
import { createTimelineItem } from '@shared/models/message'
import { projectConversationSurface, type ActivityBundle } from '@core/conversation_surface'
import { MarkdownBody } from './MarkdownBody'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { MaterialIcon } from '../ui/MaterialIcon'
import { useAppStore, type TimelineItem } from '../../stores/app_store'

function ReplyActions({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false)
  const speak = () => {
    if (speaking) {
      window.speechSynthesis.cancel()
      setSpeaking(false)
      return
    }
    const utter = new SpeechSynthesisUtterance(text)
    utter.lang = 'zh-CN'
    utter.onend = () => setSpeaking(false)
    utter.onerror = () => setSpeaking(false)
    setSpeaking(true)
    window.speechSynthesis.speak(utter)
  }
  return (
    <div className="answer-actions">
      <button type="button" className="ghost" title="复制回复" onClick={() => void navigator.clipboard.writeText(text)}>
        <WorkspaceIcon name="copy" size={15} />
      </button>
      <button type="button" className="ghost" title="有帮助">
        <WorkspaceIcon name="thumbUp" size={15} />
      </button>
      <button type="button" className="ghost" title="无帮助">
        <WorkspaceIcon name="thumbDown" size={15} />
      </button>
      {navigator.userAgent.includes('Windows') && (
        <button type="button" className="ghost" title={speaking ? '停止朗读' : '朗读回复'} onClick={speak}>
          <WorkspaceIcon name={speaking ? 'stopOutline' : 'soundOnReadOutLoudSpeaker'} size={16} />
        </button>
      )}
    </div>
  )
}

function ActivityView({ bundle }: { bundle: ActivityBundle }) {
  const [open, setOpen] = useState(false)
  const [lineId, setLineId] = useState<string | null>(null)
  return (
    <div className="activity">
      <button type="button" className="activity-l1" onClick={() => setOpen((v) => !v)}>
        <MaterialIcon name={open ? 'keyboardArrowDown' : 'keyboardArrowRight'} size={16} />
        {bundle.label}
      </button>
      {open &&
        bundle.lines.map((line) => (
          <div key={line.id} className="activity-l2-wrap">
            <button
              type="button"
              className="activity-l2"
              onClick={() => {
                if (line.paths[0]) {
                  useAppStore.getState().setDeliveryVisible(true)
                  void window.api.openFile(line.paths[0]).then((s) => {
                    useAppStore.getState().hydrate(s as never)
                    const opened = useAppStore.getState().openDocumentPath
                    if (opened) window.dispatchEvent(new CustomEvent('file-area-open', { detail: opened }))
                  })
                  return
                }
                setLineId(lineId === line.id ? null : line.id)
              }}
            >
              {line.label}
            </button>
            {lineId === line.id && line.detail && <pre className="activity-l3">{line.detail}</pre>}
          </div>
        ))}
    </div>
  )
}

export function ConversationTurnList({
  messages,
  running,
  conversationId,
}: {
  messages: TimelineItem[]
  running: boolean
  conversationId?: string | null
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const seenConversation = useRef(conversationId)
  const seenUser = useRef<string | undefined>(undefined)
  const lastUser = [...messages].reverse().find((m) => m.kind === 'userText')?.id
  const signature = messages.map((m) => `${m.id}:${m.text.length}:${m.running ? 1 : 0}`).join('|')

  const scrollToBottom = () => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }

  useLayoutEffect(() => {
    if (seenConversation.current !== conversationId) {
      seenConversation.current = conversationId
      seenUser.current = lastUser
      pinned.current = true
    } else if (lastUser && lastUser !== seenUser.current) {
      seenUser.current = lastUser
      pinned.current = true
    }
    if (pinned.current) scrollToBottom()
  }, [conversationId, lastUser, signature, running])

  useLayoutEffect(() => {
    const inner = innerRef.current
    if (!inner || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (pinned.current) scrollToBottom()
    })
    observer.observe(inner)
    return () => observer.disconnect()
  }, [])

  const items = messages.map((m) =>
    createTimelineItem({
      id: m.id,
      kind: m.kind as never,
      text: m.text,
      title: m.title,
      paths: m.paths ?? [],
      running: m.running,
      phase: m.phase,
    }),
  )
  const blocks = projectConversationSurface(items)
  return (
    <div
      className="turn-list"
      ref={listRef}
      onScroll={(event) => {
        const el = event.currentTarget
        pinned.current = el.scrollHeight - el.clientHeight - el.scrollTop <= 32
      }}
    >
      <div className="turn-list-inner" ref={innerRef}>
      {blocks.map((block, i) => {
        if (block.kind === 'user') return <div key={i} id={block.item?.id ? `msg-${block.item.id}` : undefined} className="user-bubble">{block.item?.text}</div>
        if (block.kind === 'commentary') {
          return (
            <div key={i} className="commentary">
              <MarkdownBody text={block.item?.text ?? ''} />
            </div>
          )
        }
        if (block.kind === 'answer') {
          const seconds = messages.find((m) => m.id === block.item?.id)?.elapsedSeconds
          return (
            <div key={i} className="answer">
              {seconds != null && !block.item?.running && (
                <div className="answer-elapsed">
                  {seconds === 0 ? '已完成 <1s' : seconds < 60 ? `已完成 ${seconds}s` : `已完成 ${Math.floor(seconds / 60)}m${seconds % 60}s`}
                </div>
              )}
              {block.leadingActivity && <ActivityView bundle={block.leadingActivity} />}
              <MarkdownBody text={block.item?.text ?? ''} />
              {!block.item?.running && (
                <ReplyActions text={block.item?.text ?? ''} />
              )}
            </div>
          )
        }
        if (block.kind === 'activity' && block.activity) return <ActivityView key={i} bundle={block.activity} />
        if (block.kind === 'status') {
          return (
            <div key={i} className="turn-status">
              <WorkspaceIcon name="infoCircle" size={14} />
              <span>{block.item?.title ? `${block.item.title}\n${block.item.text}` : block.item?.text}</span>
            </div>
          )
        }
        return null
      })}
      {running && <div className="working">正在工作</div>}
      </div>
    </div>
  )
}
