import { AppDialog } from '../AppDialog'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'

export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    try {
      const result = (await window.api.workRequest({
        op: 'create',
        title: data.title,
        goal: data.goal,
      })) as { id: string }
      // 浏览器的状态推送可能晚于创建响应，先确认详情页能找到新项目。
      if (!useAppStore.getState().work.projects?.some(p => p.id === result.id)) {
        useAppStore.getState().hydrate(await window.api.getState())
      }
      navigate('/projects/' + result.id)
    } catch (e) {
      fail(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AppDialog title="新建项目" className="new-project" busy={busy} onClose={onClose}>
      <form className="ui-form" onSubmit={submit} aria-busy={busy}>
        <label>
          项目名称
          <input autoFocus required name="title" maxLength={80} placeholder="例如，季度经营分析" />
        </label>
        <label>
          项目目标
          <textarea required name="goal" rows={4} placeholder="描述项目要解决的问题和预期成果" />
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} className="ghost" onClick={onClose}>
            取消
          </button>
          <button disabled={busy} className="ink-btn">
            {busy ? '创建中…' : '创建项目'}
          </button>
        </footer>
      </form>
    </AppDialog>
  )
}
