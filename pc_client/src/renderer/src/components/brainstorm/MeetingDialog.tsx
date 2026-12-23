import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { BrainstormSession } from '@shared/models/brainstorm_session'
import { useAppStore } from '../../stores/app_store'
import { AppDialog } from '../AppDialog'

export function MeetingDialog({ item, onClose }: { item?: BrainstormSession; onClose: () => void }) {
  const projects = useAppStore((s) => s.work.projects) ?? []
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const id = await window.api.brainstormSave({
        id: item?.id,
        title: String(data.get('title')),
        projectId: String(data.get('project')),
        transcript: String(data.get('transcript')),
      })
      onClose()
      if (!item) navigate('/brainstorm/' + id)
    } catch (e) {
      setBusy(false)
      setError(String(e))
    }
  }

  return (
    <AppDialog
      className="meeting-dialog"
      title={item ? '编辑会议' : '新建头脑风暴'}
      onClose={onClose}
      busy={busy}
    >
      <form className="ui-form" onSubmit={submit}>
        <label>
          会议主题
          <input
            name="title"
            required
            maxLength={100}
            pattern=".*\S.*"
            placeholder="输入本次讨论的主题"
            defaultValue={item?.title}
          />
        </label>
        <label>
          所属项目
          <select name="project" defaultValue={item?.projectId ?? ''}>
            <option value="">暂不关联项目</option>
            {item?.projectId && !projects.some((p) => p.id === item.projectId) && (
              <option value={item.projectId}>{item.projectTitle}</option>
            )}
            {projects.map((p) => (
              <option key={String(p.id)} value={String(p.id)}>
                {String(p.title)}
              </option>
            ))}
          </select>
        </label>
        <label>
          会议原文
          <textarea
            rows={item ? 10 : 5}
            name="transcript"
            defaultValue={item?.transcript}
            placeholder="粘贴已有的会议记录，或创建后开始录音"
          />
        </label>
        <small>记录仅保存在本机。关联项目不会向项目成员分享内容。</small>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="ink-btn" disabled={busy}>
            {item ? '保存' : '创建'}
          </button>
        </footer>
      </form>
    </AppDialog>
  )
}
