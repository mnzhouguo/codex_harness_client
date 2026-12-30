import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  activityLineLabel,
  commandText,
  durationLabel,
  groupTurnProgress,
  projectConversationSurface,
  summarizeActivity,
  type ActivityBundle,
  type ReceiptBlock,
  type SurfaceBlock,
  type TurnProgress,
} from '@core/conversation_surface'
import { UserMessage } from './UserMessage'
import { MarkdownBody } from './MarkdownBody'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { ArrowDown, ChevronRight, CircleAlert, CircleCheck, CircleHelp, CircleStop, FilePenLine, Plug, Search, Sparkles } from 'lucide-react'
import { CodeBlock, CopyButton } from './ReplyTools'
import { TurnNavigator } from './TurnNavigator'
import type { TimelineItem } from '@shared/models/message'
import { openDeliveryFile, useAppStore } from '../../stores/app_store'
import { OntologyPreview } from './OntologyPreview'

function ReplyActions({ item }: { item: TimelineItem }) {
  const id = useAppStore((s) => s.activeId)
  const { text, id: message, feedback: value, elapsedSeconds } = item
  const date = new Date(item.createdAt)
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
      {!Number.isNaN(date.getTime()) && (
        <time dateTime={item.createdAt} title={elapsedSeconds == null ? undefined : durationLabel(elapsedSeconds)}>
          {localTime.format(date)}
        </time>
      )}
    </div>
  )
}

function CommandIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
      <path d="m5 6.5 1.5 1.5L5 9.5M8 9.5h2" />
    </svg>
  )
}

const activityIcons = { fileChange: FilePenLine, search: Search, command: CommandIcon, connector: Plug }

function ActivityDetail({ text, label }: { text: string; label: string }) {
  return (
    <div className="activity-detail">
      <CopyButton label={label} text={text} />
      <pre className="activity-l3" tabIndex={0}>{text}</pre>
    </div>
  )
}

function CommandDetail({ item, command }: { item: TimelineItem; command: string }) {
  const output = item.text
  const log = useRef<HTMLPreElement>(null)
  const follow = useRef(true)
  useLayoutEffect(() => {
    const el = log.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [output])
  return (
    <div className="activity-l3 command-detail">
      <div className="command-input">
        <pre><span aria-hidden>$ </span>{command}</pre>
        <CopyButton label="复制命令" text={command} />
      </div>
      <div className="command-result">
        <pre ref={log} tabIndex={0} onScroll={e => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 8
        }}>{output.trim() ? output : item.running ? '正在运行命令' : '无输出'}</pre>
        {output.trim() && <CopyButton label="复制输出" text={output} />}
      </div>
      {item.exitCode != null && item.exitCode !== 0 && <small>退出代码 {item.exitCode}</small>}
    </div>
  )
}

function ActivityView({ bundle, onExpand }: { bundle: ActivityBundle | ReceiptBlock; onExpand: () => void }) {
  const activeId = useAppStore((s) => s.activeId)
  const [open, setOpen] = useState(false)
  const [expandedLines, setExpandedLines] = useState<string[]>([])
  const receipt = bundle.kind === 'receipt'
  const Icon = receipt ? (bundle.confirmed ? CircleCheck : CircleHelp) : activityIcons[bundle.type]
  const searchable = receipt ? bundle.item.text : bundle.items.map(m => activityLineLabel(m, bundle.type)).join('\n')
  function toggle(id: string) {
    if (!expandedLines.includes(id)) onExpand()
    setExpandedLines(ids => ids.includes(id) ? ids.filter(line => line !== id) : [...ids, id])
  }
  return (
    <div className="activity" data-activity-text={searchable} data-receipt={receipt ? bundle.confirmed : undefined}>
      <button
        type="button"
        className="activity-l1"
        title={receipt ? (open ? '收起原始回执' : '查看原始回执') : undefined}
        aria-expanded={open}
        onClick={() => {
          if (!open) onExpand()
          setOpen(!open)
        }}
      >
        <Icon size={16} strokeWidth={1.5} />
        {receipt ? bundle.label : summarizeActivity(bundle)}
        <ChevronRight className="activity-chevron" size={14} strokeWidth={1.6} />
      </button>
      {open && receipt && <ActivityDetail text={bundle.detail} label="复制回执" />}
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
            const expanded = expandedLines.includes(item.id)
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
                    {expanded ? '收起差异' : '查看差异'}
                  </button>
                )}
                {expanded && (item.kind === 'fileChange' ? (
                  <CodeBlock language="diff" source={detail} />
                ) : command ? (
                  <CommandDetail item={item} command={command} />
                ) : (
                  <ActivityDetail text={detail} label="复制搜索内容" />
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

function TurnDetails({ label, children, onExpand }: {
  label?: string
  children: ReactNode
  onExpand: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="turn-progress">
      {label && (
        <button type="button" className="turn-duration" aria-expanded={open} onClick={() => {
          if (!open) onExpand()
          setOpen(!open)
        }}>
          {label}<ChevronRight size={14} strokeWidth={1.6} />
        </button>
      )}
      <div className="turn-steps" hidden={!!label && !open}>{children}</div>
    </div>
  )
}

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
  const blocks = projectConversationSurface(messages)
  const prompts = blocks.filter(block => block.kind === 'user')
  const lastUser = prompts.at(-1)?.item.id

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
      else setShowJump(gap > 32)
    })
    observer.observe(inner)
    observer.observe(list)
    return () => observer.disconnect()
  }, [])

  const submitted = new Set(blocks.flatMap(b => b.kind === 'receipt' && b.committedId ? [b.committedId] : []))
  const onExpand = () => { pinned.current = false }
  function renderBlock(block: SurfaceBlock | TurnProgress): ReactNode {
    if (block.kind === 'progress') {
      const first = block.steps[0]
      const key = first.kind === 'activity' ? first.items[0].id : first.item.id
      return (
        <TurnDetails key={key} label={block.label} onExpand={onExpand}>
          {block.steps.map(renderBlock)}
        </TurnDetails>
      )
    }
    if (block.kind === 'activity' || block.kind === 'receipt') {
      return (
        <ActivityView
          key={block.kind === 'receipt' ? block.item.id : block.items[0].id}
          bundle={block}
          onExpand={onExpand}
        />
      )
    }
    const { item } = block
    if (block.kind === 'user')
      return (
        <Fragment key={item.id}>
          <TurnTime createdAt={item.createdAt} />
          <UserMessage block={block} conversationId={conversationId} running={running} />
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
      return <div key={item.id} className="turn-skill"><Sparkles size={16} strokeWidth={1.5} />{item.text}</div>
    }
    if (block.kind === 'status') {
      return (
        <div
          key={item.id}
          role="status"
          className={'turn-status' + (item.text === '已停止' ? ' stopped' : '')}
        >
          {item.text === '已停止' ? <CircleStop size={16} /> : <CircleAlert size={16} />}
          <span>
            {item.title ? `${item.title}\n${item.text}` : item.text}
          </span>
        </div>
      )
    }
    return null
  }

  return (
    <>
      <div
        className="turn-list"
        ref={listRef}
        onScroll={(event) => {
          const el = event.currentTarget
          pinned.current = el.scrollHeight - el.clientHeight - el.scrollTop <= 32
          setShowJump(!pinned.current)
        }}
      >
        <div className="turn-list-inner" ref={innerRef}>
          {groupTurnProgress(blocks, running).map(renderBlock)}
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
          blocks={blocks}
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
