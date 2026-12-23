import { AppDialog, ask, notify } from '../AppDialog'
import { Activity, useRef, useState } from 'react'
import { SettingsField } from './SettingsField'
import { useAppStore, type AppSnapshot } from '../../stores/app_store'
import { Box, Cable, Database, LogOut, Mic, Search, Settings, X } from 'lucide-react'
import { KbSettingsPanel } from './KbSettingsPanel'
import { LlmProviderSettings } from './LlmProviderSettings'
import { PathField } from './PathField'

const pages = [
  { id: 'models', group: '功能', label: '模型配置', icon: Box, keywords: '提供商 Talkweb DeepSeek Base URL API Key 默认模型' },
  { id: 'knowledge', group: '功能', label: '知识库设置', icon: Database, keywords: '云端服务地址 工作空间编号 团队知识库' },
  { id: 'voice', group: '功能', label: '语音识别', icon: Mic, keywords: '头脑风暴 豆包 ASR API Key DOUBAO_ASR_API_KEY' },
  { id: 'runtime', group: '开发', label: '工程与运行时', icon: Settings, keywords: '工作目录 cwd 路径 Codex CLI codex_harness codex.exe CODEX_HOME NAR 共享库 agent_runtime.dll 自动加载' },
  { id: 'driver', group: '开发', label: '驱动适配', icon: Cable, keywords: '专家包 专家档案 ID device-cli OH 源码根 OpenHarmony' },
] as const

type Page = (typeof pages)[number]

export function SettingsDialog() {
  const open = useAppStore((s) => s.settingsOpen)
  const initialTab = useAppStore((s) => s.settingsTab)
  return open ? <SettingsContent key={initialTab} initialTab={initialTab} /> : null
}

function SettingsContent({ initialTab }: { initialTab: Page['id'] }) {
  const setOpen = useAppStore((s) => s.setSettingsOpen)
  const runtimeStatus = useAppStore((s) => s.runtimeStatus)
  const [tab, setTab] = useState(initialTab)
  const scroll = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tab: Page['id']; text: string; error?: boolean }>()
  const initial = useAppStore.getState()
  const [cwd, setCwd] = useState(initial.workDirectory)
  const [codexBinary, setCodexBinary] = useState(initial.codexBinaryPath)
  const [codexHome, setCodexHome] = useState(initial.codexHomePath)
  const [libraryPath, setLibraryPath] = useState(initial.narLibraryPath)
  const [auto, setAuto] = useState(initial.autoStartRuntime)
  const [asrKey, setAsrKey] = useState(initial.doubaoAsrApiKey)
  const [chip, setChip] = useState(initial.chipExpertEmployeeId)
  const [cli, setCli] = useState(initial.deviceCliPath)
  const [oh, setOh] = useState(initial.ohRootPath)

  const page = pages.find((item) => item.id === tab)!
  const keyword = query.trim().toLowerCase()
  const matches = pages.filter((item) =>
    `${item.group} ${item.label} ${item.keywords}`.toLowerCase().includes(keyword),
  )
  const statusLabel = { ready: '已就绪', failed: '失败', idle: '未加载' }[runtimeStatus]

  function selectPage(item: Page) {
    setTab(item.id)
    setQuery('')
    setNotice(undefined)
    if (scroll.current) scroll.current.scrollTop = 0
  }

  const patch = {
    voice: { doubaoAsrApiKey: asrKey },
    driver: { chipExpertEmployeeId: chip, deviceCliPath: cli, ohRootPath: oh },
    runtime: {
      workDirectory: cwd,
      codexBinaryPath: codexBinary,
      codexHomePath: codexHome,
      narLibraryPath: libraryPath,
      autoStartRuntime: auto,
    },
  }

  async function signOut() {
    const confirmed = await ask({
      title: '主动退出',
      message: '退出后需重新登录，未保存的设置将丢失。',
      action: '确认退出',
      danger: true,
    })
    if (!confirmed) return
    try {
      await window.api.workRequest({ op: 'logout' })
      setOpen(false)
    } catch (error) {
      notify(String(error))
    }
  }

  async function apply(action: 'save' | 'reload' | 'stop') {
    if (tab === 'models' || tab === 'knowledge') return
    setBusy(true)
    setNotice(undefined)
    try {
      const data = tab === 'runtime' ? { ...patch.runtime, reloadRuntime: action === 'reload' } : patch[tab]
      const snapshot = await (action === 'stop' ? window.api.stopRuntime() : window.api.saveSettings(data)) as AppSnapshot
      if (tab === 'runtime') useAppStore.setState({ runtimeStatus: snapshot.runtimeStatus })
      if (tab === 'voice') setAsrKey(snapshot.doubaoAsrApiKey)
      if (action === 'reload' && snapshot.runtimeStatus !== 'ready') {
        setNotice({ tab, text: '配置已保存，运行时未就绪', error: true })
      } else {
        setNotice({ tab, text: action === 'stop' ? '已卸载' : '已保存' })
      }
    } catch (error) {
      setNotice({ tab, text: error instanceof Error ? error.message : '操作失败，请重试', error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AppDialog className="settings-dialog" title="设置" onClose={() => setOpen(false)}>
      <aside className="settings-nav">
        <div className="settings-search">
          <Search size={16} strokeWidth={1.6} />
          <input
            type="search"
            placeholder="搜索设置项"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && matches.length) selectPage(matches[0])
            }}
          />
        </div>
        {['功能', '开发'].map((group) => {
          const items = matches.filter((item) => item.group === group)
          return items.length > 0 && (
            <div className="settings-group" key={group}>
              <h3>{group}</h3>
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={tab === item.id ? 'page' : undefined}
                  onClick={() => selectPage(item)}
                >
                  <item.icon size={16} strokeWidth={1.6} /> {item.label}
                </button>
              ))}
            </div>
          )
        })}
        {!matches.length && <p className="footnote">没有匹配的设置项</p>}
        <div className="settings-group">
          <button type="button" disabled={busy} onClick={signOut}>
            <LogOut size={16} strokeWidth={1.6} /> 主动退出
          </button>
        </div>
      </aside>
      <button className="settings-close ghost" type="button" title="关闭" onClick={() => setOpen(false)}>
        <X size={16} />
      </button>
      <section
        ref={scroll}
        className="settings-scroll"
        aria-label={page.label}
        onChange={() => setNotice(undefined)}
      >
        <Activity mode={tab === 'models' ? 'visible' : 'hidden'}>
          <LlmProviderSettings />
        </Activity>
        <Activity mode={tab === 'knowledge' ? 'visible' : 'hidden'}>
          <KbSettingsPanel />
        </Activity>
        {tab === 'runtime' && (
          <div className="settings-card">
            <header>
              <div>
                <h2>运行时</h2>
                <p>查看本机引擎状态，设置启动方式。</p>
              </div>
              <span className={`status-chip ${runtimeStatus}`}>{statusLabel}</span>
            </header>
            <label className="settings-row">
              <span>
                <strong>自动加载</strong>
                <span className="settings-description">启动应用时自动加载运行时。</span>
              </span>
              <input type="checkbox" role="switch" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            </label>
          </div>
        )}
        {tab !== 'models' && tab !== 'knowledge' && (
          <div className="settings-card">
            {tab === 'runtime' && (
              <>
                <header>
                  <div>
                    <h2>工程与运行时路径</h2>
                    <p>修改路径后，点击「保存并加载」。</p>
                  </div>
                </header>
                <PathField label="工作目录 (cwd)" value={cwd} onChange={setCwd} />
                <PathField label="Codex CLI · codex_harness 构建产物 (codex.exe)" file value={codexBinary} onChange={setCodexBinary}>
                  <button type="button" className="outline-btn" onClick={() => setCodexBinary('D:\\code\\codex_harness\\codex-rs\\target\\debug\\codex.exe')}>
                    探测构建产物
                  </button>
                </PathField>
                <PathField label="CODEX_HOME" value={codexHome} onChange={setCodexHome} />
                <PathField label="自研 NAR · 共享库路径 (agent_runtime.dll)" file value={libraryPath} onChange={setLibraryPath}>
                  <button type="button" className="outline-btn" onClick={() => setLibraryPath('D:\\code\\native-agent-runtime\\build\\tdd\\src\\Release\\agent_runtime.dll')}>
                    自动探测 DLL
                  </button>
                </PathField>
              </>
            )}
            {tab === 'voice' && (
              <>
                <header>
                  <div>
                    <h2>豆包语音识别</h2>
                    <p>将头脑风暴中的发言实时转写为文字。</p>
                  </div>
                </header>
                <SettingsField
                  label="豆包 ASR API Key"
                  description="环境变量 DOUBAO_ASR_API_KEY"
                  type="password"
                  value={asrKey}
                  disabled={busy}
                  onChange={(e) => setAsrKey(e.target.value)}
                  placeholder="输入 API Key"
                />
              </>
            )}
            {tab === 'driver' && (
              <>
                <header>
                  <div>
                    <h2>驱动适配专家包</h2>
                    <p>为驱动适配专家指定本机工具和 OpenHarmony 源码目录。</p>
                  </div>
                </header>
                <SettingsField
                  label="专家档案 ID"
                  description="用于同步驱动适配专家包。"
                  value={chip}
                  onChange={(e) => setChip(e.target.value)}
                  placeholder="输入专家档案 ID"
                />
                <SettingsField
                  label="device-cli 路径"
                  description="可执行文件或其所在目录。"
                  value={cli}
                  onChange={(e) => setCli(e.target.value)}
                  placeholder="输入本机路径"
                />
                <SettingsField
                  label="OH 源码根目录"
                  description="OpenHarmony 工程的根目录。"
                  value={oh}
                  onChange={(e) => setOh(e.target.value)}
                  placeholder="输入工程路径"
                />
              </>
            )}
            {notice?.tab === tab && notice.error && <p className="settings-error" role="alert">{notice.text}</p>}
            <footer className="settings-actions">
              {notice?.tab === tab && !notice.error && <span className="status-chip ready" role="status">{notice.text}</span>}
              {tab === 'runtime' && (
                <>
                  {runtimeStatus !== 'idle' && (
                    <button type="button" className="danger-btn" disabled={busy} onClick={() => apply('stop')}>
                      卸载运行时
                    </button>
                  )}
                  <button type="button" className="outline-btn" disabled={busy} onClick={() => apply('save')}>保存</button>
                </>
              )}
              <button type="button" className="accent-btn" disabled={busy} onClick={() => apply(tab === 'runtime' ? 'reload' : 'save')}>
                {tab === 'runtime' ? '保存并加载' : tab === 'driver' ? '保存并同步专家包' : '保存'}
              </button>
            </footer>
          </div>
        )}
      </section>
    </AppDialog>
  )
}
