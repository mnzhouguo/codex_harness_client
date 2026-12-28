import { useState } from 'react'
import { useAppStore } from '../../stores/app_store'
import { SettingsField } from './SettingsField'

export function CloudSettingsPanel() {
  const url = useAppStore((s) => s.cloudBaseUrl)
  const account = useAppStore((s) => s.work.account)
  const [status, setStatus] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')

  async function refresh() {
    setStatus('busy')
    try {
      const work = await window.api.workList()
      setStatus(work.error ? 'error' : 'done')
    } catch {
      setStatus('error')
    }
  }

  return (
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
      <SettingsField label="团队服务地址" description="登录和同步项目时使用，由系统配置。" value={url} readOnly />
      {status === 'error' && <p className="settings-error" role="alert">项目刷新失败，请检查网络和登录状态。</p>}
      {status === 'done' && <p role="status">项目列表已刷新。</p>}
    </div>
  )
}
