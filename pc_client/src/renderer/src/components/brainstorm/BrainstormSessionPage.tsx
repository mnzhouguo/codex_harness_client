import { ArrowLeft, FileText, ListChecks, Mic, NotebookPen, Pencil, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { useNavigate, useParams } from 'react-router-dom'
import type { BrainstormSession } from '@shared/models/brainstorm_session'
import { useAppStore } from '../../stores/app_store'
import { MeetingCapture } from '../../capture/brainstorm_capture'
import { ask } from '../AppDialog'
import { MarkdownBody } from '../conversation/MarkdownBody'
import { meetingDate, meetingStatus } from './BrainstormBoard'
import { MeetingDialog } from './MeetingDialog'

export function BrainstormSessionPage() {
  const { id } = useParams()
  const item = useAppStore((s) => s.brainstorms.find((b) => b.id === id))
  const navigate = useNavigate()
  if (!item)
    return (
      <main className="meeting-empty">
        未找到头脑风暴
        <button className="outline-btn" onClick={() => navigate('/brainstorm')}>
          返回列表
        </button>
      </main>
    )
  return <Meeting key={item.id} item={item} />
}

function Meeting({ item }: { item: BrainstormSession }) {
  const navigate = useNavigate()
  const hasKey = useAppStore((s) => !!s.doubaoAsrApiKey.trim())
  const settings = useAppStore((s) => s.setSettingsOpen)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [recording, setRecording] = useState<'idle' | 'connecting' | 'live' | 'stopping'>('idle')
  const organizing = !!item.organizing
  const [actions, setActions] = useState(false)
  const capture = useRef<MeetingCapture | null>(null)
  const paper = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const archived = item.status === 'committed'
  const stale = !!item.minutesMd && !archived && item.status !== 'ended'
  const busy = recording !== 'idle' || organizing

  useEffect(
    () => () => {
      const current = capture.current
      capture.current = null
      void current?.stop().catch(() => {})
    },
    [],
  )

  useEffect(() => {
    const el = paper.current
    if (el && follow.current && recording !== 'idle') el.scrollTop = el.scrollHeight
  }, [item.transcript, recording])

  async function stop(reason?: unknown) {
    const current = capture.current
    if (!current) return
    capture.current = null
    setRecording('stopping')
    try {
      await current.stop()
    } catch (e) {
      reason ??= e
    }
    if (reason)
      setError(reason instanceof DOMException ? '无法使用麦克风，请检查设备和录音权限。' : String(reason))
    setRecording('idle')
  }

  async function record() {
    if (capture.current) return stop()
    if (!hasKey) return settings(true, 'voice')
    setError('')
    setRecording('connecting')
    const current = new MeetingCapture()
    capture.current = current
    try {
      await current.start(item.id, (error) => {
        if (capture.current === current) void stop(error)
      })
      if (capture.current === current) setRecording('live')
    } catch (e) {
      if (capture.current === current) await stop(e)
    }
  }

  async function summarize() {
    if (
      item.minutesMd &&
      !(await ask({
        title: '重新整理会议？',
        message: '整理成功后会替换本机纪要和行动项，包括已勾选的建议。',
        action: '重新整理',
      }))
    )
      return
    setActions(false)
    setError('')
    try {
      await window.api.brainstormSummarize(item.id)
    } catch (e) {
      setError(String(e))
    }
  }

  return (
    <main className="work-page meeting">
      <PanelGroup direction="horizontal">
        <Panel defaultSize={50} minSize={32}>
          <section className="meeting-pane">
            <header className="meeting-head">
              <button
                aria-label="返回列表"
                title="返回列表"
                className="project-btn icon-only"
                onClick={() => navigate('/brainstorm')}
              >
                <ArrowLeft size={18} />
              </button>
              <h1 title={item.title}>{item.title}</h1>
              {!archived && (
                <button
                  aria-label="编辑会议"
                  title="编辑会议"
                  className="project-btn icon-only"
                  disabled={busy}
                  onClick={() => setEditing(true)}
                >
                  <Pencil size={16} />
                </button>
              )}
              {!archived && (
                <button
                  className="outline-btn"
                  disabled={organizing || recording === 'stopping'}
                  onClick={record}
                  title={hasKey ? '使用豆包语音识别转写录音' : '前往语音识别设置'}
                >
                  {recording === 'live' ? (
                    <Square size={13} fill="currentColor" color="var(--danger)" />
                  ) : (
                    <Mic size={15} />
                  )}
                  {recording === 'live'
                    ? '停止录音'
                    : recording === 'connecting'
                      ? '取消连接'
                      : recording === 'stopping'
                        ? '正在停止…'
                        : hasKey
                          ? '开始录音'
                          : '配置语音识别'}
                </button>
              )}
            </header>
            <div
              className="meeting-paper"
              ref={paper}
              onScroll={(e) => {
                const el = e.currentTarget
                follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
              }}
            >
              <div className="meeting-meta">
                <strong>会议原文</strong>
                <span>{item.projectTitle || '未关联项目'}</span>
                <span>
                  {recording === 'live'
                    ? '录音中'
                    : recording === 'connecting'
                      ? '正在连接…'
                      : meetingStatus(item)}
                </span>
                <time>{meetingDate(item)}</time>
              </div>
              {error && (
                <p role="alert" className="asr-error">
                  {error}
                </p>
              )}
              {item.transcript ? (
                <article aria-label="会议原文" className="meeting-transcript">
                  {item.transcript.split(/\n+|(?<=[。！？])(?=.{60})/u).map((part, i) => (
                    <p key={i}>{part}</p>
                  ))}
                </article>
              ) : (
                <div className="meeting-empty">
                  <NotebookPen size={38} />
                  {archived ? '未保留会议原文' : busy ? '等待转写…' : '开始录音，或添加已有的会议记录'}
                  {!archived && !busy && (
                    <button className="outline-btn" onClick={() => setEditing(true)}>
                      添加原文
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        </Panel>
        <PanelResizeHandle className="resize-handle" />
        <Panel defaultSize={50} minSize={32}>
          <section className="meeting-pane">
            <header className="meeting-head">
              <nav className="meeting-tabs" aria-label="整理结果">
                <button aria-pressed={!actions} onClick={() => setActions(false)}>
                  <FileText size={16} />
                  会议纪要
                </button>
                <button aria-pressed={actions} onClick={() => setActions(true)}>
                  <ListChecks size={16} />
                  行动项 {item.todos.length || ''}
                </button>
              </nav>
              {!archived && !!item.transcript.trim() && (
                <button className="ink-btn" disabled={busy} onClick={summarize}>
                  {organizing ? '整理中…' : item.minutesMd ? '重新整理' : '整理纪要'}
                </button>
              )}
            </header>
            <div className="meeting-paper" key={String(actions)}>
              {stale && <p className="meeting-meta">原文已更新，以下为上次整理的结果。</p>}
              {actions && item.todos.length ? (
                <>
                  <p className="meeting-meta">
                    {archived ? '历史行动项' : '勾选要保留的建议。选择仅保存在本机，不会创建项目任务。'}
                  </p>
                  {item.todos.map((todo, index) => (
                    <label className="meeting-todo" key={index}>
                      {!archived && (
                        <input
                          type="checkbox"
                          disabled={busy || stale}
                          checked={!!todo.selected}
                          onChange={(e) =>
                            void window.api
                              .brainstormPick(item.id, index, e.target.checked)
                              .catch((e) => setError(String(e)))
                          }
                        />
                      )}
                      <span>
                        <strong>{todo.title}</strong>
                        {todo.description && <p>{todo.description}</p>}
                        <small>
                          责任人 {todo.owner || '待确认'}　截止日期 {todo.due || '待确认'}
                        </small>
                        {todo.source && <blockquote>{todo.source}</blockquote>}
                      </span>
                    </label>
                  ))}
                </>
              ) : !actions && item.minutesMd ? (
                <MarkdownBody text={item.minutesMd} cite={false} />
              ) : (
                <div className="meeting-empty" role="status">
                  {actions ? <ListChecks size={40} /> : <FileText size={40} />}
                  {organizing
                    ? '正在整理会议记录…'
                    : actions
                      ? '暂无行动项'
                      : archived
                        ? '未保留本地纪要'
                        : '整理后可在这里查看会议摘要、结论和行动项'}
                </div>
              )}
            </div>
          </section>
        </Panel>
      </PanelGroup>
      {editing && <MeetingDialog item={item} onClose={() => setEditing(false)} />}
    </main>
  )
}
