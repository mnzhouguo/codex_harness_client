import { useState } from 'react'
import { MessageCircleQuestion, ShieldCheck } from 'lucide-react'
import { useAppStore } from '../../stores/app_store'

export function TurnPromptPanel() {
  const prompt = useAppStore((s) => s.pendingPrompt)
  const target = useAppStore((s) => s.runTarget)
  const values = useAppStore((s) => s.drafts[target?.conversationId ?? '']?.answers) ?? {}
  const editDraft = useAppStore((s) => s.editDraft)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!prompt || !target) return null
  const key = target.runId + '/' + prompt.requestId + '/'
  const answer = async (result: unknown) => {
    setBusy(true)
    try {
      await window.api.answerPrompt(target, prompt.requestId, result)
      editDraft(target.conversationId, { answers: undefined })
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  const questions = prompt.kind === 'questions'
  return (
    <form
      className="prompt-panel"
      onSubmit={(event) => {
        event.preventDefault()
        const answers = Object.fromEntries(
          prompt.questions.map((q) => [q.id, { answers: [values[key + q.id]?.trim()] }]),
        )
        void answer(questions ? { answers } : { decision: 'accept' })
      }}
    >
      <strong className="prompt-title">
        {questions ? <MessageCircleQuestion size={18} /> : <ShieldCheck size={18} />}
        {prompt.title}
      </strong>
      {!questions && <pre>{prompt.detail}</pre>}
      {prompt.kind === 'permissions' && <pre>{JSON.stringify(prompt.permissions, null, 2)}</pre>}
      {prompt.questions.map((q) => {
        const value = values[key + q.id] ?? ''
        const choose = (v: string) =>
          editDraft(target.conversationId, { answers: { ...values, [key + q.id]: v } })
        return (
          <fieldset key={q.id}>
            <legend>{q.question}</legend>
            {q.options.map((option) => (
              <button
                type="button"
                disabled={busy}
                aria-pressed={option === value}
                key={option}
                onClick={() => choose(option)}
              >
                {option}
              </button>
            ))}
            <input
              disabled={busy}
              required
              aria-label={q.question}
              placeholder="输入你的回答"
              value={value}
              onChange={(e) => choose(e.target.value)}
            />
          </fieldset>
        )
      })}
      {error && <div role="alert">{error}</div>}
      <div className="prompt-actions">
        <button
          className="ink-btn"
          disabled={busy || prompt.questions.some((q) => !values[key + q.id]?.trim())}
        >
          {questions ? '提交回答' : '允许'}
        </button>
        {!questions && (
          <button
            className="outline-btn"
            type="button"
            disabled={busy}
            onClick={() => answer({ decision: 'decline' })}
          >
            拒绝
          </button>
        )}
        <button
          type="button"
          className="ghost"
          disabled={busy}
          onClick={() => void window.api.stop(target).catch((e) => setError(String(e)))}
        >
          停止
        </button>
      </div>
    </form>
  )
}
