import { useEffect, useMemo, useState } from 'react'
import { activeConversation, useAppStore } from '../../stores/app_store'
import { TurnPromptPanel } from './TurnPromptPanel'
import { ModelPicker } from './ModelPicker'
import { Mascot } from './Mascot'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { MaterialIcon } from '../ui/MaterialIcon'
import { GroupPicker } from './GroupPicker'

function contextTokens(messages: { text: string }[], draft: string): number {
  const enc = new TextEncoder()
  let bytes = 1 + messages.length + enc.encode(draft).length
  for (const message of messages) bytes += enc.encode(message.text).length
  return Math.ceil(bytes / 3)
}

export function ChatComposer({
  expanded = false,
  draft,
  onDraft,
  hintText,
  contextLabel,
}: {
  expanded?: boolean
  draft?: string
  onDraft?: (text: string) => void
  hintText?: string
  contextLabel?: string
}) {
  const running = useAppStore((s) => s.turnRunning)
  const prompt = useAppStore((s) => s.pendingPrompt)
  const state = useAppStore()
  const conv = activeConversation(state)
  const composerDraft = useAppStore((s) => s.composerDraft)
  const [text, setText] = useState(draft ?? '')
  const [menu, setMenu] = useState(false)
  const [expertMenu, setExpertMenu] = useState(false)
  const [files, setFiles] = useState<string[]>([])
  const tokens = useMemo(
    () => contextTokens(conv?.messages ?? [], text),
    [conv?.messages, text],
  )

  useEffect(() => {
    if (draft != null) setText(draft)
  }, [draft])

  useEffect(() => {
    if (!composerDraft) return
    setText(composerDraft)
    onDraft?.(composerDraft)
    void window.api.saveSettings({ consumeComposerDraft: true }).then((s) => useAppStore.getState().hydrate(s as never))
  }, [composerDraft, onDraft])

  useEffect(() => {
    if (!menu && !expertMenu) return
    const close = () => {
      setMenu(false)
      setExpertMenu(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [menu, expertMenu])

  if (prompt) return <TurnPromptPanel />

  const submit = () => {
    if (running && !text.trim() && files.length === 0) {
      void window.api.stop().then((s) => useAppStore.getState().hydrate(s as never))
      return
    }
    if (!text.trim() && files.length === 0) return
    const payload = text
    const attached = files
    setText('')
    setFiles([])
    onDraft?.('')
    const send = running ? window.api.steer : window.api.send
    void send(payload, attached).then((s) => useAppStore.getState().hydrate(s as never))
  }

  const canSend = text.trim().length > 0 || files.length > 0
  const canStop = running && !canSend
  const attach = (kind: 'file' | 'folder') => {
    setMenu(false)
    const pick = kind === 'file' ? window.api.pickFile() : window.api.openDirectory()
    void pick.then((picked) => {
      if (typeof picked === 'string') setFiles((prev) => (prev.includes(picked) ? prev : [...prev, picked]))
    })
  }

  return (
    <div className={`composer-wrap ${expanded ? 'expanded' : ''}`}>
      <Mascot size={expanded ? 62 : 39} />
      <div className={expanded ? 'composer-shell' : undefined}>
        <div className={`composer ${expanded ? 'expanded' : ''}`}>
          {contextLabel && <div className="composer-context">{contextLabel}</div>}
          {files.length > 0 && (
            <div className="attach-row">
              {files.map((path) => (
                <button key={path} type="button" className="attach-chip" onClick={() => setFiles(files.filter((p) => p !== path))}>
                  {path.split(/[\\/]/).pop()}
                </button>
              ))}
            </div>
          )}
          <textarea
            value={text}
            placeholder={
              hintText ?? (expanded ? '今天帮你做些什么？@ 添加上下文，/ 调用技能与指令' : '输入消息…')
            }
            onChange={(e) => {
              setText(e.target.value)
              onDraft?.(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.shiftKey) return
              if (e.key === 'Enter') {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="composer-bar">
            <div className="composer-left">
              <div className="attach-wrap" onMouseDown={(e) => e.stopPropagation()}>
                <button type="button" className="ghost" title="新增文件" onClick={() => setMenu((v) => !v)}>
                  <WorkspaceIcon name="plusComposer" size={22} />
                </button>
                {menu && (
                  <div className="attach-menu">
                    <button type="button" onClick={() => attach('file')}>
                      本地文件
                    </button>
                    <button type="button" onClick={() => attach('folder')}>
                      文件夹
                    </button>
                  </div>
                )}
              </div>
              <div className="expert-wrap" onMouseDown={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="expert-chip"
                  title="选择本对话专家（能力随专家隔离）"
                  disabled={running}
                  onClick={() => setExpertMenu((v) => !v)}
                >
                  <MaterialIcon name="badgeOutlined" size={16} />
                  <span className="expert-label">{conv?.expertRole?.trim() ? conv.expertRole : '选择专家'}</span>
                  <WorkspaceIcon name="chevronDown" size={16} />
                </button>
                {expertMenu && (
                  <div className="attach-menu expert-menu">
                    <button type="button" onClick={() => setExpertMenu(false)}>
                      <WorkspaceIcon name="check" size={16} /> 不指定专家
                    </button>
                    <button type="button" disabled>
                      暂无专家（检查云端）
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="composer-right">
              {!expanded && (
                <span className="context-ring" title={`上下文用量估算　${tokens} / 128,000 tokens`}>
                  <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
                    <circle cx="7" cy="7" r="5.2" fill="none" stroke="#d8d8d8" strokeWidth="2.5" />
                    <circle
                      cx="7"
                      cy="7"
                      r="5.2"
                      fill="none"
                      stroke="#515151"
                      strokeWidth="2.5"
                      strokeDasharray={`${Math.min(1, tokens / 128000) * 32.67} 32.67`}
                      transform="rotate(-90 7 7)"
                    />
                  </svg>
                </span>
              )}
              <span className={`engine-chip ${expanded ? 'pill' : ''}`}>
                Codex CLI <WorkspaceIcon name="chevronDown" size={16} />
              </span>
              <ModelPicker expanded={expanded} />
              <button
                type="button"
                className={`send ${expanded ? '' : 'compact'} ${canSend || canStop ? 'ready' : ''}`}
                title={canStop ? '停止' : running ? '插话（Enter）' : '发送（Enter）'}
                onClick={submit}
              >
                <WorkspaceIcon name={canStop ? 'stopOutline' : 'arrowUp'} size={18} />
              </button>
            </div>
          </div>
        </div>
        {expanded && <GroupPicker />}
      </div>
    </div>
  )
}
