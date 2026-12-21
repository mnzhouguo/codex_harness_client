import { useEffect, useState } from 'react'
import { useAppStore } from '../../stores/app_store'

export function KbSettingsPanel() {
  const url = useAppStore((s) => s.cloudBaseUrl)
  const space = useAppStore((s) => s.cloudWorkspaceId)
  const chipId = useAppStore((s) => s.chipExpertEmployeeId)
  const deviceCli = useAppStore((s) => s.deviceCliPath)
  const ohRoot = useAppStore((s) => s.ohRootPath)
  const [busy, setBusy] = useState(true)
  const [chipBusy, setChipBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [chip, setChip] = useState(chipId)
  const [cli, setCli] = useState(deviceCli)
  const [oh, setOh] = useState(ohRoot)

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
    setChip(chipId)
    setCli(deviceCli)
    setOh(ohRoot)
  }, [chipId, deviceCli, ohRoot])

  useEffect(() => {
    connect()
  }, [])

  const saveChip = () => {
    setChipBusy(true)
    void window.api
      .saveSettings({ chipExpertEmployeeId: chip, deviceCliPath: cli, ohRootPath: oh })
      .then((s) => useAppStore.getState().hydrate(s as never))
      .finally(() => setChipBusy(false))
  }

  return (
    <div className="kb-panel">
      <label className="float-field">
        <span>云端服务地址</span>
        <input defaultValue={url} />
      </label>
      <div className="kb-row">
        <label className="float-field">
          <span>工作空间编号</span>
          <input defaultValue={String(space)} />
        </label>
        <button type="button" className="accent-btn" onClick={connect}>
          {busy ? '正在连接…' : '连接并同步'}
        </button>
      </div>
      {error && <p className="kb-error">{error}</p>}
      <div className="section-title">驱动适配专家包</div>
      <label className="float-field">
        <span>专家档案 ID（驱动适配）</span>
        <input value={chip} onChange={(e) => setChip(e.target.value)} placeholder="76ddd743-ac4d-4ae5-95bc-acba8dbf41e2" />
      </label>
      <label className="float-field">
        <span>本机 device-cli 路径</span>
        <input value={cli} onChange={(e) => setCli(e.target.value)} placeholder="可执行文件或所在目录" />
      </label>
      <label className="float-field">
        <span>本机 OH 源码根</span>
        <input value={oh} onChange={(e) => setOh(e.target.value)} placeholder="OpenHarmony 工程根目录" />
      </label>
      <button type="button" className="accent-btn" onClick={saveChip} disabled={busy || chipBusy}>
        {chipBusy ? '正在同步专家包…' : '保存并同步专家包'}
      </button>
      <div className="section-title">选择知识库</div>
      <div className="kb-empty">
        {busy ? <span className="kb-spinner" /> : error ? null : '连接云端后选择团队知识库。'}
      </div>
    </div>
  )
}
