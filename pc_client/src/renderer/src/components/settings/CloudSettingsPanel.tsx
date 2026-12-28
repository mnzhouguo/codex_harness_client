import { useState } from 'react'
import { useAppStore } from '../../stores/app_store'
import { SettingsField } from './SettingsField'
import { PathField } from './PathField'

export function CloudSettingsPanel() {
  const url = useAppStore(s => s.cloudBaseUrl)
  const account = useAppStore(s => s.work.account)
  const [status, setStatus] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  async function refresh() {
    setStatus('busy')
    try {
      const work = await window.api.workList()
      setStatus(work.error ? 'error' : 'done')
    } catch { setStatus('error') }
  }
  return <>
    <div className="settings-card">
      <header>
        <div>
          <h2>账号与团队</h2>
          <p>登录后自动获取团队信息。可随时刷新团队项目列表。</p>
        </div>
        <button type="button" className="outline-btn" disabled={status === 'busy'} onClick={refresh}>
          {status === 'busy' ? '正在刷新…' : '刷新项目'}
        </button>
      </header>
      <dl className="settings-identity">
        <div><dt>当前账号</dt><dd>{account?.name || '未登录'}</dd></div>
        <div><dt>所属团队</dt><dd>{account?.workspaceName?.trim() || '暂未获取团队名称'}</dd></div>
      </dl>
      <SettingsField label="团队服务地址" description="由管理员统一配置，用于登录和同步项目。" value={url} readOnly />
      {status === 'error' && <p className="settings-error" role="alert">项目刷新失败，请检查网络和登录状态。</p>}
      {status === 'done' && <p role="status">项目列表已刷新。</p>}
    </div>
    <OntologySettings />
  </>
}

function OntologySettings() {
  const saved = useAppStore(s => s.ontology)
  const [draft, set] = useState(saved)
  const [notice, tell] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  if (!draft) return null
  const change = (patch: Partial<typeof draft>) => { set({ ...draft, ...patch }); tell(''); fail('') }
  async function save() {
    wait(true)
    try {
      const result = await window.api.saveSettings({ ontology: draft })
      useAppStore.setState({ ontology: result.ontology })
      set(result.ontology)
      tell('本体连接已保存')
    } catch (e) { fail(String(e)) }
    finally { wait(false) }
  }
  return <div className="settings-card">
    <header><div><h2>项目本体</h2>
      <p>在「项目工作空间 → 本体能力」选择接入方式。使用团队服务时无需填写 MCP 凭证。</p></div></header>
    <SettingsField label="团队本体连接器 ID" description="项目授权此连接器时自动启用。留空则仅按项目开关判断。"
      value={draft.connectorId} disabled={busy} onChange={e => change({ connectorId: e.target.value })} />
    <details className="bridge-settings">
      <summary>独立 MCP 服务与后台任务</summary>
      <SettingsField label="本体服务地址" description="仅用于独立服务。切换时请更换对应的凭证文件。"
        value={draft.bridgeUrl} disabled={busy} onChange={e => change({ bridgeUrl: e.target.value })} />
      <PathField file label="本体凭证文件" value={draft.keyFile} disabled={busy} onChange={keyFile => change({ keyFile })} />
      <label className="settings-row">
        <span><strong>接收后台本体任务</strong><span className="settings-description">仅桌面端，执行前需要你确认。</span></span>
        <input type="checkbox" role="switch" checked={draft.jobs} disabled={busy} onChange={e => change({ jobs: e.target.checked })} />
      </label>
    </details>
    {error && <p role="alert" className="settings-error">{error}</p>}
    {notice && <p role="status" className="settings-notice">{notice}</p>}
    <footer className="settings-actions"><button className="accent-btn" disabled={busy || JSON.stringify(saved) === JSON.stringify(draft)} onClick={save}>保存本体连接</button></footer>
  </div>
}
