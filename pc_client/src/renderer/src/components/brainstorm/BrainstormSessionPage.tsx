import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'
import { MarkdownBody } from '../conversation/MarkdownBody'
import { startCapture, stopCapture } from '../../capture/brainstorm_capture'
import { MaterialIcon } from '../ui/MaterialIcon'

export function BrainstormSessionPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const session = useAppStore((s) => s.brainstorms.find((b) => b.id === id))
  const asrKey = useAppStore((s) => s.doubaoAsrApiKey)
  const [error, setError] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const committed = session?.status === 'committed'

  useEffect(() => {
    if (!session || committed || session.status !== 'live') return
    void ensureCapture()
    return () => {
      stopCapture()
      void window.api.asrStop()
    }
  }, [session?.id, session?.status, committed])

  const ensureCapture = async () => {
    if (!session || committed || recording) return
    if (!asrKey.trim()) {
      setError('请先配置豆包 ASR API Key（设置或环境变量 DOUBAO_ASR_API_KEY）')
      return
    }
    setError(null)
    try {
      await window.api.asrStart(asrKey)
      await startCapture()
      setRecording(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  if (!session) return <div className="work-page">未找到头脑风暴</div>
  return (
    <div className="brainstorm-session">
      <header>
        <button
          type="button"
          className="ghost"
          title="返回列表"
          onClick={() => {
            stopCapture()
            void window.api.asrStop()
            void window.api.brainstormSelect(null)
            navigate('/brainstorm')
          }}
        >
          <MaterialIcon name="arrowBack" size={18} />
        </button>
        <h1>{session.title}</h1>
        <div className="brainstorm-head-actions">
          <span className="muted">{session.projectTitle}</span>
          {!committed && session.status === 'live' && (
            <button type="button" className="ghost" onClick={() => void ensureCapture()}>
              <span style={recording ? { color: '#f04438' } : undefined}>
                <MaterialIcon name={recording ? 'mic' : 'micNone'} size={16} />
              </span>{' '}
              {recording ? '录音中' : '开始录音'}
            </button>
          )}
          <button type="button" className="ghost">
            立即整理
          </button>
          {!committed && (
            <button type="button" className="accent-btn">
              结束并确认
            </button>
          )}
        </div>
      </header>
      {error && <div className="asr-error">{error}</div>}
      <div className="brainstorm-panes">
        <section>
          <h2>实时语音记录</h2>
          <p>{session.transcript || '开启录音后，转写内容将显示在这里。'}</p>
        </section>
        <section>
          <div className="minutes-head">
            <h2>会议纪要与待办</h2>
            <small>Skill: brainstorm-minutes · Codex</small>
          </div>
          <div className="minutes-box">
            <MarkdownBody text={session.minutesMd || '_等待 Codex 按云端 Skill 整理…_'} cite={false} />
          </div>
          <h3>待办（确认前可勾选）</h3>
          {session.todos.length === 0 ? (
            <p className="muted">暂无待办</p>
          ) : (
            session.todos.map((t) => <p key={t.title}>{t.title}</p>)
          )}
        </section>
      </div>
    </div>
  )
}
