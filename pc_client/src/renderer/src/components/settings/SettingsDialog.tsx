import { AppDialog, ask, notify } from '../AppDialog'
import { Activity, useRef, useState } from 'react'
import { SettingsField } from './SettingsField'
import { useAppStore } from '../../stores/app_store'
import { Box, Database, LogOut, Mic, Search, Settings, X } from 'lucide-react'
import { KbSettingsPanel } from './KbSettingsPanel'
import { LlmProviderSettings } from './LlmProviderSettings'
import { PathField } from './PathField'

const pages = [
  { id: 'models', group: '功能', label: '模型配置', icon: Box, keywords: '提供商 Talkweb DeepSeek Base URL API Key 默认模型' },
  { id: 'knowledge', group: '功能', label: '知识库设置', icon: Database, keywords: '云端服务地址 工作空间编号 团队知识库' },
  { id: 'voice', group: '功能', label: '语音识别', icon: Mic, keywords: '头脑风暴 豆包 ASR API Key DOUBAO_ASR_API_KEY' },
  { id: 'runtime', group: '开发', label: '工程与运行时', icon: Settings, keywords: '工作目录 cwd 路径 Codex CLI codex_harness codex.exe CODEX_HOME 自动加载' },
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
  const [auto, setAuto] = useState(initial.autoStartRuntime)
  const [asrKey, setAsrKey] = useState(initial.doubaoAsrApiKey)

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
    runtime: {
      workDirectory: cwd,
      codexBinaryPath: codexBinary,
      codexHomePath: codexHome,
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

  async function apply(action: 'save' | 'reload' | 'stop' | 'detect') {
    if (tab === 'models' || tab === 'knowledge') return
    setBusy(true)
    setNotice(undefined)
    try {
      if (action === 'detect') {
        const binary = await window.api.detectCodexBinary()
        if (!binary) throw new Error('未找到自编译的 Codex，请先构建或手动选择')
        setCodexBinary(binary)
        setNotice({ tab, text: '已找到构建产物' })
        return
      }
      const data = tab === 'runtime' ? { ...patch.runtime, reloadRuntime: action === 'reload' } : patch[tab]
      const snapshot = await (action === 'stop' ? window.api.stopRuntime() : window.api.saveSettings(data))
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
                  <button type="button" className="outline-btn" disabled={busy} onClick={() => apply('detect')}>
                    探测构建产物
                  </button>
                </PathField>
                <PathField label="CODEX_HOME" value={codexHome} onChange={setCodexHome} />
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
                {tab === 'runtime' ? '保存并加载' : '保存'}
              </button>
            </footer>
          </div>
        )}
      </section>
    </AppDialog>
  )
}
