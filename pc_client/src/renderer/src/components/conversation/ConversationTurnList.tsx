import { useLayoutEffect, useRef, useState } from 'react'
import { createTimelineItem } from '@shared/models/message'
import { projectConversationSurface, type ActivityBundle } from '@core/conversation_surface'
import { MarkdownBody } from './MarkdownBody'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { Bot, ChevronRight, FilePenLine, Terminal } from 'lucide-react'
import { openDeliveryFile, useAppStore, type TimelineItem } from '../../stores/app_store'

function ReplyActions({ text, message }: { text: string; message?: string }) {
  const id = useAppStore((s) => s.activeId)
  const value = useAppStore(
    (s) => s.conversations.find((c) => c.id === id)?.messages.find((m) => m.id === message)?.feedback,
  )
  const rate = (next: number) =>
    window.api.saveSettings({ conversationId: id, feedback: { message, value: next === value ? 0 : next } })
  const [notice, setNotice] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setNotice('已复制')
    } catch {
      setNotice('无法访问剪贴板，请手动复制')
    }
  }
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
      <button type="button" className="ghost" title="复制回复" onClick={copy}>
        <WorkspaceIcon name="copy" size={15} />
      </button>
      <button
        type="button"
        className="ghost"
        title="有帮助"
        aria-pressed={value === 1}
        onClick={() => void rate(1)}
      >
        <WorkspaceIcon name="thumbUp" size={15} />
      </button>
      <button
        type="button"
        className="ghost"
        title="无帮助"
        aria-pressed={value === -1}
        onClick={() => void rate(-1)}
      >
        <WorkspaceIcon name="thumbDown" size={15} />
      </button>
      {navigator.userAgent.includes('Windows') && (
        <button type="button" className="ghost" title={speaking ? '停止朗读' : '朗读回复'} onClick={speak}>
          <WorkspaceIcon name={speaking ? 'stopOutline' : 'soundOnReadOutLoudSpeaker'} size={16} />
        </button>
      )}
      {notice && <small role="status">{notice}</small>}
    </div>
  )
}

function ActivityView({ bundle, seconds }: { bundle: ActivityBundle | null; seconds?: number }) {
  const activeId = useAppStore((s) => s.activeId)
  const [open, setOpen] = useState(false)
  const [lineId, setLineId] = useState<string | null>(null)
  const elapsed =
    seconds == null || (seconds === 0 && bundle?.lines.length)
      ? undefined
      : '已完成 ' +
        (seconds === 0
          ? '<1s'
          : seconds < 60
            ? seconds + 's'
            : Math.floor(seconds / 60) + 'm' + (seconds % 60) + 's')
  if (!bundle?.lines.length) {
    const label = elapsed ?? bundle?.label
    return label ? <div className="activity-l1">{label}</div> : null
  }
  return (
    <div className="activity">
      <button
        type="button"
        className="activity-l1"
        aria-expanded={open}
        aria-label={elapsed ? elapsed + '，' + bundle.label : bundle.label}
        title={bundle.label}
        onClick={() => setOpen(!open)}
      >
        {elapsed ?? bundle.label}
        <ChevronRight size={15} />
      </button>
      {open && elapsed && bundle.label !== '工作过程' && (
        <div className="activity-summary">{bundle.label}</div>
      )}
      {open &&
        bundle.lines.map((line) =>
          line.kind === 'assistantText' ? (
            <div key={line.id} className="activity-note">
              <MarkdownBody text={line.label} />
            </div>
          ) : (
            <div key={line.id} className="activity-l2-wrap">
              <button
                type="button"
                className="activity-l2"
                title={line.label}
                disabled={!line.paths.length && !line.detail}
                aria-expanded={!line.paths.length && line.detail ? lineId === line.id : undefined}
                onClick={() => {
                  if (line.paths[0]) {
                    void openDeliveryFile(activeId, line.paths[0], undefined, true)
                    return
                  }
                  setLineId(lineId === line.id ? null : line.id)
                }}
              >
                {line.kind === 'fileChange' ? <FilePenLine size={14} /> : <Terminal size={14} />}
                <span>{line.label}</span>
              </button>
              {line.paths.length > 0 && line.detail && (
                <button
                  className="ghost"
                  aria-expanded={lineId === line.id}
                  onClick={() => setLineId(lineId === line.id ? null : line.id)}
                >
                  查看差异
                </button>
              )}
              {lineId === line.id && line.detail && <pre className="activity-l3">{line.detail}</pre>}
            </div>
          ),
        )}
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
  const stage = useAppStore((s) => s.runStates?.[conversationId ?? ''])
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
    if (!running || !inner || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (pinned.current) scrollToBottom()
    })
    observer.observe(inner)
    return () => observer.disconnect()
  }, [running])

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
          if (block.kind === 'user')
            return (
              <div key={i} id={block.item?.id ? `msg-${block.item.id}` : undefined} className="user-bubble">
                {block.item?.text}
              </div>
            )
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
              <div key={block.item?.id} className="answer">
                <div className="answer-author">
                  <span>
                    <Bot size={16} />
                  </span>
                  鸿蒙 AI 大脑
                </div>
                <ActivityView
                  bundle={block.leadingActivity}
                  seconds={block.item?.running ? undefined : seconds}
                />
                <MarkdownBody text={block.item?.text ?? ''} />
                {!block.item?.running && (
                  <ReplyActions message={block.item?.id} text={block.item?.text ?? ''} />
                )}
              </div>
            )
          }
          if (block.kind === 'activity' && block.activity)
            return <ActivityView key={block.activity.items[0]?.id} bundle={block.activity} />
          if (block.kind === 'status') {
            return (
              <div key={i} className="turn-status">
                <WorkspaceIcon name="infoCircle" size={14} />
                <span>
                  {block.item?.title ? `${block.item.title}\n${block.item.text}` : block.item?.text}
                </span>
              </div>
            )
          }
          return null
        })}
        {running && (
          <div className="working">
            {stage && stage !== '执行中'
              ? stage
              : messages.some((m) => m.running && m.kind === 'command')
                ? '正在执行工具'
                : '正在工作'}
          </div>
        )}
      </div>
    </div>
  )
}
