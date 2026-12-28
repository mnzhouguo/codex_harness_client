import { useLayoutEffect, useRef, useState } from 'react'
import { projectConversationSurface, type ActivityBundle } from '@core/conversation_surface'
import { QuotedMessage } from './ReaderLink'
import { MarkdownBody } from './MarkdownBody'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { ArrowDown, ChevronRight, FilePenLine, Search, Terminal, Undo2 } from 'lucide-react'
import { appendToDraft, CodeBlock, CopyButton } from './ReplyTools'
import { Mascot } from './Mascot'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import type { TimelineItem } from '@shared/models/message'
import { openDeliveryFile, useAppStore } from '../../stores/app_store'

import { OntologyPreview } from './OntologyPreview'
function ReplyActions({ text, message }: { text: string; message?: string }) {
  const id = useAppStore((s) => s.activeId)
  const value = useAppStore(
    (s) => s.conversations.find((c) => c.id === id)?.messages.find((m) => m.id === message)?.feedback,
  )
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
    return label ? <span className="activity-l1">{label}</span> : null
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
      {open && (
        <div className="activity-steps">
          {elapsed && bundle.label !== '工作过程' && <div className="activity-summary">{bundle.label}</div>}
          {bundle.lines.map((line) =>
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
                  {line.kind === 'fileChange' ? (
                    <FilePenLine size={14} />
                  ) : line.label.startsWith('搜索') ? (
                    <Search size={14} />
                  ) : (
                    <Terminal size={14} />
                  )}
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
                {lineId === line.id &&
                  line.detail &&
                  (line.kind === 'fileChange' ? (
                    <CodeBlock language="diff" source={line.detail} />
                  ) : (
                    <pre className="activity-l3">{line.detail}</pre>
                  ))}
              </div>
            ),
          )}
        </div>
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
  const [showJump, setShowJump] = useState(false)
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
    pinned.current = true
    if (showJump) setShowJump(false)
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
    if (!inner || !listRef.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (pinned.current && running) scrollToBottom()
      else if (listRef.current) {
        const el = listRef.current
        setShowJump(el.scrollHeight - el.clientHeight - el.scrollTop > 80)
      }
    })
    observer.observe(inner)
    observer.observe(listRef.current)
    return () => observer.disconnect()
  }, [running])

  const blocks = projectConversationSurface(messages)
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
          {blocks.map((block, i) => {
            if (block.kind === 'user')
              return (
                <div key={block.item?.id} id={`msg-${block.item?.id}`} className="user-turn">
                  {block.item?.paths?.map((path) => (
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
                  {block.item?.text && <QuotedMessage text={block.item.text} />}
                  {block.item?.text && (
                    <div className="answer-actions">
                      <CopyButton text={block.item?.text ?? ''} label="复制提问" />
                      <button title="填回输入框" onClick={() => appendToDraft(block.item?.text ?? '')}>
                        <Undo2 size={15} />
                      </button>
                    </div>
                  )}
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
              return (
                <div key={block.item?.id} className="answer">
                  <div className="answer-head">
                    <div className="answer-author">
                      <Mascot size={26} />
                      企业 AI 空间
                    </div>
                    <ActivityView
                      bundle={block.leadingActivity}
                      seconds={block.item?.running ? undefined : block.item?.elapsedSeconds}
                    />
                  </div>
                  <MarkdownBody interactive streaming={block.item?.running} text={block.item?.text ?? ''} />
                  {!block.item?.running && (
                    <ReplyActions message={block.item?.id} text={block.item?.text ?? ''} />
                  )}
                </div>
              )
            }
            if (block.kind === 'activity' && block.activity)
              return <ActivityView key={block.activity.items[0]?.id} bundle={block.activity} />
            if (block.kind === 'status' && block.item?.text.startsWith('本体预览 ') && conversationId) {
              const preview = block.item.text.slice(5, 41)
              return (
                <OntologyPreview
                  key={block.item.id}
                  item={block.item}
                  conversationId={conversationId}
                  busy={running}
                  done={messages.some(
                    (m) =>
                      m.kind === 'status' && m.text.startsWith('本体写回回执 ') && m.text.includes(preview),
                  )}
                />
              )
            }
            if (block.kind === 'status' && block.item?.text.startsWith('事务验证回执 ')) {
              try {
                const r = JSON.parse(block.item.text.slice('事务验证回执 '.length))
                if (r.rolledBack)
                  return (
                    <details className="ontology-preview" key={i}>
                      <summary>事务验证通过 · 已回滚 · 未写入正式计划</summary>
                      <p>
                        事务内共 {r.simulation.plans} 条计划、{r.simulation.tasks} 条任务、
                        {r.simulation.events.length} 条事件。关键路径 {r.simulation.analysis.minimumDays} 天。
                      </p>
                      <p>{r.simulation.analysis.criticalPath.join(' → ')}</p>
                      <small>预览编号 {r.previewId}</small>
                    </details>
                  )
              } catch {
                /* Keep original receipt visible. */
              }
            }
            if (block.kind === 'status') {
              return (
                <div
                  key={block.item?.id}
                  role="status"
                  className={'turn-status' + (block.item?.text === '已停止' ? ' stopped' : '')}
                >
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
      {showJump && (
        <button className="jump-latest" type="button" title="回到最新消息" onClick={scrollToBottom}>
          <ArrowDown size={17} />
        </button>
      )}
    </>
  )
}
