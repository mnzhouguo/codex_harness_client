import { useEffect, useState } from 'react'
import { useAppStore } from '../../stores/app_store'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { KbSettingsPanel } from './KbSettingsPanel'
import { LlmProviderSettings } from './LlmProviderSettings'
import { PathField } from './PathField'

export function SettingsDialog() {
  const open = useAppStore((s) => s.settingsOpen)
  const setOpen = useAppStore((s) => s.setSettingsOpen)
  const initialTab = useAppStore((s) => s.settingsTab)
  const workDirectory = useAppStore((s) => s.workDirectory)
  const asr = useAppStore((s) => s.doubaoAsrApiKey)
  const binary = useAppStore((s) => s.codexBinaryPath)
  const home = useAppStore((s) => s.codexHomePath)
  const nar = useAppStore((s) => s.narLibraryPath)
  const autoStart = useAppStore((s) => s.autoStartRuntime)
  const runtimeStatus = useAppStore((s) => s.runtimeStatus)
  const [tab, setTab] = useState<'knowledge' | 'models'>(initialTab)
  const [query, setQuery] = useState('')
  const [cwd, setCwd] = useState(workDirectory)
  const [codexBinary, setCodexBinary] = useState(binary)
  const [codexHome, setCodexHome] = useState(home)
  const [libraryPath, setLibraryPath] = useState(nar)
  const [asrKey, setAsrKey] = useState(asr)
  const [auto, setAuto] = useState(autoStart)

  useEffect(() => {
    if (!open) return
    setTab(initialTab)
    setCwd(workDirectory)
    setCodexBinary(binary)
    setCodexHome(home)
    setLibraryPath(nar)
    setAsrKey(asr)
    setAuto(autoStart)
  }, [open, initialTab, workDirectory, binary, home, nar, asr, autoStart])

  if (!open) return null
  const items = [
    { id: 'knowledge' as const, label: '知识库设置', icon: 'bookOpen' as const },
    { id: 'models' as const, label: '模型配置', icon: 'bolt' as const },
  ].filter((item) => item.label.includes(query.trim()))
  const statusLabel = runtimeStatus === 'ready' ? '已就绪' : runtimeStatus === 'failed' ? '失败' : '未加载'

  const save = (reload: boolean) => {
    void window.api
      .saveSettings({
        workDirectory: cwd,
        codexBinaryPath: codexBinary,
        codexHomePath: codexHome,
        narLibraryPath: libraryPath,
        doubaoAsrApiKey: asrKey,
        autoStartRuntime: auto,
        reloadRuntime: reload,
      })
      .then((s) => useAppStore.getState().hydrate(s as never))
    void reload
  }

  return (
    <div className="dialog-mask" onClick={() => setOpen(false)}>
      <div className="dialog settings-dialog" onClick={(e) => e.stopPropagation()}>
        <aside className="settings-nav">
          <div className="settings-search">
            <WorkspaceIcon name="search" size={16} />
            <input placeholder="搜索设置项" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="nav-section">功能</div>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? 'selected' : ''}
              onClick={() => setTab(item.id)}
            >
              <WorkspaceIcon name={item.icon} size={16} /> {item.label}
            </button>
          ))}
          {items.length === 0 && <div className="footnote">没有匹配的设置项</div>}
        </aside>
        <section className="settings-body">
          <header className="settings-head">
            <h2>{tab === 'knowledge' ? '知识库设置' : '模型配置'}</h2>
            <div className="settings-head-actions">
              {tab === 'models' && (
                <>
                  {runtimeStatus !== 'idle' && (
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() => void window.api.stopRuntime().then((s) => useAppStore.getState().hydrate(s as never))}
                    >
                      卸载运行时
                    </button>
                  )}
                  <button type="button" className="ghost" onClick={() => save(false)}>
                    保存
                  </button>
                  <button type="button" className="accent-btn" onClick={() => save(true)}>
                    保存并加载
                  </button>
                </>
              )}
              <button type="button" className="ghost" title="关闭" onClick={() => setOpen(false)}>
                <WorkspaceIcon name="xCrossed" size={16} />
              </button>
            </div>
          </header>
          <div className={`settings-scroll ${tab === 'knowledge' ? 'kb-scroll' : ''}`}>
            {tab === 'knowledge' ? (
              <div className="settings-card kb-card">
                <KbSettingsPanel />
              </div>
            ) : (
              <>
                <div className="settings-card">
                  <div className="card-title">模型提供商</div>
                  <LlmProviderSettings />
                </div>
                <div className="settings-card">
                  <div className="card-title">
                    工程与运行时路径
                    <span className={`status-chip ${runtimeStatus}`}>{statusLabel}</span>
                  </div>
                  <PathField
                    label="工作目录 (cwd)"
                    value={cwd}
                    onChange={setCwd}
                    onBrowse={() =>
                      void window.api.openDirectory().then((picked) => {
                        if (typeof picked === 'string') setCwd(picked)
                      })
                    }
                  />
                  <div className="caption">Codex CLI</div>
                  <PathField
                    label="codex_harness 构建产物 (codex.exe)"
                    value={codexBinary}
                    onChange={setCodexBinary}
                    onBrowse={() =>
                      void window.api.pickFile().then((picked) => {
                        if (typeof picked === 'string') setCodexBinary(picked)
                      })
                    }
                  />
                  <button
                    type="button"
                    className="outline-btn"
                    onClick={() => setCodexBinary('D:\\code\\codex_harness\\codex-rs\\target\\debug\\codex.exe')}
                  >
                    探测构建产物
                  </button>
                  <PathField
                    label="CODEX_HOME"
                    value={codexHome}
                    onChange={setCodexHome}
                    onBrowse={() =>
                      void window.api.openDirectory().then((picked) => {
                        if (typeof picked === 'string') setCodexHome(picked)
                      })
                    }
                  />
                  <div className="caption">自研 NAR</div>
                  <PathField
                    label="共享库路径 (agent_runtime.dll)"
                    value={libraryPath}
                    onChange={setLibraryPath}
                    onBrowse={() =>
                      void window.api.pickFile().then((picked) => {
                        if (typeof picked === 'string') setLibraryPath(picked)
                      })
                    }
                  />
                  <button
                    type="button"
                    className="outline-btn"
                    onClick={() =>
                      setLibraryPath('D:\\code\\native-agent-runtime\\build\\tdd\\src\\Release\\agent_runtime.dll')
                    }
                  >
                    自动探测 DLL
                  </button>
                  <label className="switch-row">
                    启动应用时自动加载运行时
                    <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
                  </label>
                </div>
                <div className="settings-card">
                  <div className="card-title">头脑风暴 · 豆包语音识别</div>
                  <label>
                    豆包 ASR API Key
                    <input
                      type="password"
                      value={asrKey}
                      onChange={(e) => setAsrKey(e.target.value)}
                      placeholder="也可设环境变量 DOUBAO_ASR_API_KEY"
                    />
                  </label>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
