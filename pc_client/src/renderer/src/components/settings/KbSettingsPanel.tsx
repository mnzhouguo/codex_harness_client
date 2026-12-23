import { useEffect, useState } from 'react'
import { SettingsField } from './SettingsField'
import { useAppStore } from '../../stores/app_store'

export function KbSettingsPanel() {
  const url = useAppStore((s) => s.cloudBaseUrl)
  const space = useAppStore((s) => s.cloudWorkspaceId)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const connect = () => {
    setBusy(true)
    setError(null)
    void window.api.workList().then((w) => {
      const snap = w as { error?: string | null }
      useAppStore.setState({ work: w as never })
      setError(snap.error ? '无法连接云端服务，请检查服务是否已启动、地址或网络是否正确。' : null)
      setBusy(false)
    })
  }

  useEffect(() => {
    connect()
  }, [])

  return (
    <>
      <div className="settings-card">
        <header>
          <div>
            <h2>知识库连接</h2>
            <p>连接云端工作空间，同步团队知识库。</p>
          </div>
          <button type="button" className="outline-btn" disabled={busy} onClick={connect}>
            {busy ? '正在连接…' : '连接并同步'}
          </button>
        </header>
        <SettingsField label="云端服务地址" description="团队知识库所在的服务地址。" defaultValue={url} />
        <SettingsField label="工作空间编号" description="需要同步的工作空间 ID。" defaultValue={String(space)} />
        {error && <p className="settings-error" role="alert">{error}</p>}
      </div>
      <div className="settings-card">
        <div className="settings-row">
          <div>
            <h2>选择知识库</h2>
            <p>{busy ? '正在同步知识库…' : '连接云端后可选择团队知识库。'}</p>
          </div>
          {busy && <span className="kb-spinner" />}
        </div>
      </div>
    </>
  )
}
