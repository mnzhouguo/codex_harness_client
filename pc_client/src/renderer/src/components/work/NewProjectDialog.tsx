import { AppDialog } from '../AppDialog'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'

export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const { people = [], agents = [], me } = useAppStore((s) => s.work)
  const navigate = useNavigate()
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    try {
      const result = (await window.api.workRequest({
        ...data,
        op: 'create',
        approved: !!data.approved,
        criteria: String(data.criteria)
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      })) as { id: string }
      navigate('/projects/' + result.id)
    } catch (e) {
      fail(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AppDialog title="新建适配项目" className="new-project" busy={busy} onClose={onClose}>
      <form className="ui-form" onSubmit={submit} aria-busy={busy}>
        <label>
          项目名称
          <input autoFocus required name="title" maxLength={80} placeholder="例如，鸿蒙平板横屏适配" />
        </label>
        <label>
          交付目标
          <textarea required name="goal" placeholder="希望解决什么问题？" />
        </label>
        <label>
          验收标准 · 每行一条
          <textarea required name="criteria" rows={3} placeholder="横屏时提交按钮完整可见并可点击" />
        </label>
        <div className="team-grid">
          {['developer', 'tester'].map((key, i) => (
            <label key={key}>
              {i ? '真机测试' : '开发责任人'}
              <select name={key} defaultValue={me} required>
                {people.filter((p) => !p.disabled && !p.external).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            适配 Agent
            <select name="agent" required defaultValue="auto">
              <option value="auto">自动匹配技能</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.role}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="inline-check">
          <input type="checkbox" name="approved" /> 允许自动指派、开工和返工，最多执行三次
        </label>
        <small>共享文件前仍需本人确认。项目创建人负责最终验收。</small>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} className="ghost" onClick={onClose}>
            取消
          </button>
          <button disabled={busy} className="ink-btn">
            {busy ? '规划中…' : '创建并规划'}
          </button>
        </footer>
      </form>
    </AppDialog>
  )
}
