import { useAppStore } from '../../stores/app_store'

export function TurnPromptPanel() {
  const prompt = useAppStore((s) => s.pendingPrompt)
  if (!prompt) return null
  return (
    <div className="prompt-panel">
      <div className="prompt-title">{prompt.title}</div>
      {prompt.detail && <pre>{prompt.detail}</pre>}
      <div className="prompt-actions">
        {prompt.kind === 'questions' ? (
          <button type="button" onClick={() => void window.api.answerPrompt({ answers: {} })}>
            提交
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() =>
                void window.api.answerPrompt(
                  prompt.kind === 'permissions'
                    ? { permissions: prompt.permissions ?? {}, scope: 'turn' }
                    : { decision: 'accept' },
                )
              }
            >
              允许
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() =>
                void window.api.answerPrompt(
                  prompt.kind === 'permissions' ? { permissions: {} } : { decision: 'decline' },
                )
              }
            >
              拒绝
            </button>
          </>
        )}
        <button type="button" className="ghost" onClick={() => void window.api.stop()}>
          停止
        </button>
      </div>
    </div>
  )
}
