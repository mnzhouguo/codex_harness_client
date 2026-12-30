import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import {
  activityLineLabel,
  commandText,
  projectConversationSurface,
  summarizeActivity,
  type ActivityBundle,
  type ReceiptBlock,
} from '@core/conversation_surface'
import { QuotedMessage } from './ReaderLink'
import { MarkdownBody } from './MarkdownBody'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { ArrowDown, ChevronRight, CircleCheck, CircleHelp, FilePenLine, Plug, Search, SquareTerminal, Undo2 } from 'lucide-react'
import { appendToDraft, CodeBlock, CopyButton } from './ReplyTools'
import { TurnNavigator } from './TurnNavigator'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import type { TimelineItem } from '@shared/models/message'
import { openDeliveryFile, useAppStore } from '../../stores/app_store'
import { OntologyPreview } from './OntologyPreview'

function ReplyActions({ item }: { item: TimelineItem }) {
  const id = useAppStore((s) => s.activeId)
  const { text, id: message, feedback: value, elapsedSeconds } = item
  const rate = (next: number) =>
    window.api.saveSettings({ conversationId: id, feedback: { message, value: next === value ? 0 : next } })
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
      <CopyButton text={text} label="复制回复" />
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
      {window.speechSynthesis && (
        <button type="button" className="ghost" title={speaking ? '停止朗读' : '朗读回复'} onClick={speak}>
          <WorkspaceIcon name={speaking ? 'stopOutline' : 'soundOnReadOutLoudSpeaker'} size={16} />
        </button>
      )}
      {elapsedSeconds != null && (
        <small>已完成 {elapsedSeconds < 1 ? '<1' : elapsedSeconds}s</small>
      )}
    </div>
  )
}

const activityIcons = { fileChange: FilePenLine, search: Search, command: SquareTerminal, connector: Plug }

function ActivityView({ bundle, onExpand }: { bundle: ActivityBundle | ReceiptBlock; onExpand: () => void }) {
  const activeId = useAppStore((s) => s.activeId)
  const [open, setOpen] = useState(false)
  const [lineId, setLineId] = useState<string | null>(null)
  const receipt = bundle.kind === 'receipt'
  const Icon = receipt ? (bundle.confirmed ? CircleCheck : CircleHelp) : activityIcons[bundle.type]
  const searchable = receipt ? bundle.item.text
    : bundle.type === 'connector' ? bundle.items.map(m => m.text).join('\n') : undefined
  function toggle(id: string) {
    if (id !== lineId) onExpand()
    setLineId(id === lineId ? null : id)
  }
  return (
    <div className="activity" data-activity-text={searchable} data-receipt={receipt ? bundle.confirmed : undefined}>
      <button
        type="button"
        className="activity-l1"
        title={receipt ? (open ? '收起原始回执' : '查看原始回执') : undefined}
        aria-expanded={open}
        onClick={() => {
          if (!open && !receipt) onExpand()
          setOpen(!open)
        }}
      >
        <Icon size={16} strokeWidth={1.5} />
        {receipt ? bundle.label : summarizeActivity(bundle)}
        <ChevronRight className="activity-chevron" size={14} strokeWidth={1.6} />
      </button>
      {open && receipt && <pre className="activity-l3">{bundle.detail}</pre>}
      {open && !receipt && (
        <div className="activity-steps">
          {bundle.items.map((item) => {
            const label = activityLineLabel(item, bundle.type)
            if (bundle.type === 'connector') return (
              <div className="activity-l2" key={item.id} title={label}>
                <Icon size={16} strokeWidth={1.5} />
                <span>{label}</span>
              </div>
            )
            const path = item.paths[0]
            const expanded = lineId === item.id
            const command = bundle.type === 'command' ? commandText(item.title ?? '') : ''
            const detail = item.text.trim()
            return (
              <div key={item.id} className="activity-l2-wrap">
                <button
                  type="button"
                  className="activity-l2"
                  title={label}
                  disabled={!path && !detail && !command}
                  aria-expanded={path ? undefined : expanded}
                  onClick={() => path ? void openDeliveryFile(activeId, path, undefined, true) : toggle(item.id)}
                >
                  <Icon size={16} strokeWidth={1.5} />
                  <span>{label}</span>
                </button>
                {path && detail && (
                  <button className="ghost" aria-expanded={expanded} onClick={() => toggle(item.id)}>
                    查看差异
                  </button>
                )}
                {expanded && (item.kind === 'fileChange' ? (
                  <CodeBlock language="diff" source={detail} />
                ) : (
                  <pre className="activity-l3">{[command, detail].filter(Boolean).join('\n\n')}</pre>
                ))}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

const localTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })

function TurnTime({ createdAt }: { createdAt: string }) {
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return null
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const day = date.toDateString() === today.toDateString() ? '今天'
    : date.toDateString() === yesterday.toDateString() ? '昨天'
    : date.toLocaleDateString('zh-CN')
  return <time className="turn-time" dateTime={createdAt}>{day} {localTime.format(date)}</time>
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
  const [showJump, setShowJump] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const prompts = messages.filter((m) => m.kind === 'userText')
  const lastUser = prompts.at(-1)?.id

  const scrollToBottom = () => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
    pinned.current = true
    setShowJump(false)
  }

  useLayoutEffect(() => {
    scrollToBottom()
  }, [conversationId, lastUser])

  useLayoutEffect(() => {
    const inner = innerRef.current
    const list = listRef.current
    if (!inner || !list || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const gap = list.scrollHeight - list.clientHeight - list.scrollTop
      if (pinned.current || gap <= 1) scrollToBottom()
      else setShowJump(gap > 80)
    })
    observer.observe(inner)
    observer.observe(list)
    return () => observer.disconnect()
  }, [])

  const blocks = projectConversationSurface(messages)
  const submitted = new Set(blocks.flatMap(b => b.kind === 'receipt' && b.committedId ? [b.committedId] : []))
  return (
    <>
      <div
        className="turn-list"
        ref={listRef}
        onScroll={(event) => {
          const el = event.currentTarget
          pinned.current = el.scrollHeight - el.clientHeight - el.scrollTop <= 32
          setShowJump(el.scrollHeight - el.clientHeight - el.scrollTop > 80)
        }}
      >
        <div className="turn-list-inner" ref={innerRef}>
          {blocks.map((block) => {
            if (block.kind === 'activity' || block.kind === 'receipt') {
              return (
                <ActivityView
                  key={block.kind === 'receipt' ? block.item.id : block.items[0].id}
                  bundle={block}
                  onExpand={() => { pinned.current = false }}
                />
              )
            }
            const { item } = block
            if (block.kind === 'user')
              return (
                <Fragment key={item.id}>
                  <TurnTime createdAt={item.createdAt} />
                  <div id={`msg-${item.id}`} className="user-turn">
                    {item.paths?.map((path) => (
                      <button
                        className="attach-chip"
                        key={path}
                        title={path}
                        onClick={() => void openDeliveryFile(conversationId ?? null, path, undefined, true)}
                      >
                        <FileTypeIcon path={path} />
                        <span>{path.split(/[\\/]/).pop()}</span>
                      </button>
                    ))}
                    {item.text && <QuotedMessage text={item.text} />}
                    {item.text && (
                      <div className="answer-actions">
                        <CopyButton text={item.text} label="复制提问" />
                        <button title="填回输入框" onClick={() => appendToDraft(item.text)}>
                          <Undo2 size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                </Fragment>
              )
            if (block.kind === 'commentary') {
              return (
                <div key={item.id} className="commentary">
                  <MarkdownBody text={item.text} />
                </div>
              )
            }
            if (block.kind === 'answer') {
              return (
                <div key={item.id} className="answer">
                  <MarkdownBody interactive streaming={item.running} text={item.text} />
                  {!item.running && <ReplyActions item={item} />}
                </div>
              )
            }
            if (block.kind === 'status' && item.text.startsWith('本体预览 ') && conversationId) {
              const preview = item.text.slice(5, 41)
              return (
                <OntologyPreview
                  key={item.id}
                  item={item}
                  conversationId={conversationId}
                  busy={running}
                  done={submitted.has(preview)}
                />
              )
            }
            if (block.kind === 'status' && item.text.startsWith('已加载技能 · ')) {
              return <div key={item.id} className="turn-skill"><WorkspaceIcon name="check" size={14} />{item.text}</div>
            }
            if (block.kind === 'status') {
              return (
                <div
                  key={item.id}
                  role="status"
                  className={'turn-status' + (item.text === '已停止' ? ' stopped' : '')}
                >
                  <WorkspaceIcon name="infoCircle" size={14} />
                  <span>
                    {item.title ? `${item.title}\n${item.text}` : item.text}
                  </span>
                </div>
              )
            }
            return null
          })}
          {running && (
            <div className="working" role="status">
              {stage && stage !== '执行中'
                ? stage
                : messages.some((m) => m.running && m.kind === 'command')
                  ? '正在执行工具'
                  : messages.at(-1)?.kind === 'assistantText' && messages.at(-1)?.running
                    ? '正在回复'
                    : '正在处理'}
            </div>
          )}
        </div>
      </div>
      {prompts.length > 1 && (
        <TurnNavigator
          key={conversationId}
          conversationId={conversationId}
          prompts={prompts}
          messages={messages}
          listRef={listRef}
        />
      )}
      {showJump && (
        <button className="jump-latest" type="button" title="回到最新消息" onClick={scrollToBottom}>
          <ArrowDown size={17} />
        </button>
      )}
    </>
  )
}
