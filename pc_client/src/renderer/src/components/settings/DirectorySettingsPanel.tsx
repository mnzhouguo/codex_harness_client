import { useState } from 'react'
import { useMatch } from 'react-router-dom'
import { FolderKanban, FolderOpen } from 'lucide-react'
import { activeConversation, useAppStore } from '../../stores/app_store'
import { LocalWorkspaceDialog } from '../work/LocalWorkspaceDialog'
import { PathField } from './PathField'

export function DirectorySettingsPanel() {
  const personal = useAppStore(s => s.workDirectory)
  const projects = useAppStore(s => s.work.projects)?.filter(p => p.phase !== 'archived') ?? []
  const detail = useMatch('/projects/:id')
  const chat = useMatch('/')
  const active = useAppStore(s => activeConversation(s)?.environment.project?.projectId)
  const [chosen, choose] = useState<string>()
  const preferred = chosen ?? detail?.params.id ?? (chat ? active : undefined)
  const project = projects.find(p => p.id === preferred) ?? (projects.length === 1 ? projects[0] : undefined)
  const [editing, setEditing] = useState<string>()
  const [draft, setDraft] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, fail] = useState('')
  const path = draft ?? personal

  async function save() {
    setSaving(true)
    try {
      const result = await window.api.saveSettings({ workDirectory: path.trim() })
      useAppStore.setState({ workDirectory: result.workDirectory })
      setDraft(undefined)
      setSaved(true)
    } catch (e) {
      fail(e instanceof Error ? e.message : '保存失败，请重新选择文件夹')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="settings-card directory-card">
        <header>
          <FolderOpen size={20} />
          <div>
            <h2>个人对话</h2>
            <p>从「新建对话」开始时，默认在这个文件夹里工作。</p>
          </div>
        </header>
        <PathField label="个人默认工作目录" value={path} disabled={saving} placeholder="选择一个本机文件夹"
          onChange={value => { setDraft(value); setSaved(false); fail('') }} />
        {error && <p role="alert" className="settings-error">{error}</p>}
        <div className="directory-action">
          {saved ? <span role="status">个人默认工作目录已保存</span> : <p>修改后，历史对话和项目的工作目录保持不变。</p>}
          <button type="button" className="accent-btn" onClick={save}
            disabled={saving || !path.trim() || path.trim() === personal}>保存个人目录</button>
        </div>
      </div>
      <div className="settings-card directory-card">
        <header>
          <FolderKanban size={20} />
          <div>
            <h2>项目工作空间</h2>
            <p>从项目或任务发起的对话使用各自项目的工作目录，与个人默认目录分开设置。</p>
          </div>
        </header>
        {projects.length > 0 ? <>
          <label className="directory-select">选择项目
            <select value={project?.id ?? ''} onChange={e => choose(e.target.value)}>
              {!project && <option value="" disabled>请选择要配置的项目</option>}
              {projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
          <div className="directory-action">
            <p>分别管理项目资料、交付成果和 AI 能力。仅在本机生效。</p>
            <button className="outline-btn" type="button" disabled={!project} onClick={() => setEditing(project?.id)}>配置工作空间</button>
          </div>
        </> : <p className="directory-empty">暂无可配置的项目。创建或加入项目后，可在这里设置工作空间。</p>}
      </div>
      {editing && <LocalWorkspaceDialog id={editing} onClose={() => setEditing(undefined)} />}
    </>
  )
}
