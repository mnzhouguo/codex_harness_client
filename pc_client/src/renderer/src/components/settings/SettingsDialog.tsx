import { AppDialog, ask, notify } from '../AppDialog'
import { Activity, useEffect, useRef, useState } from 'react'
import { SettingsField } from './SettingsField'
import { activeConversation, useAppStore } from '../../stores/app_store'
import { Box, Check, ChevronDown, FolderOpen, LogOut, Mic, Search, Settings, Users, X } from 'lucide-react'
import { DirectorySettingsPanel } from './DirectorySettingsPanel'
import { CloudSettingsPanel } from './CloudSettingsPanel'
import { LlmProviderSettings } from './LlmProviderSettings'
import { PathField } from './PathField'

const pages = [
  { id: 'directories', group: '通用', label: '工作目录', icon: FolderOpen, keywords: '个人默认工作目录 项目工作空间 本地设置 资料 成果 路径 文件夹 cwd' },
  { id: 'cloud', group: '通用', label: '账号与团队', icon: Users, keywords: '云服务配置 云端服务地址 团队名称 刷新项目 本体连接 MCP 凭证' },
  { id: 'models', group: '功能', label: '模型配置', icon: Box, keywords: '提供商 Base URL API Key 默认模型 探测' },
  { id: 'voice', group: '功能', label: '语音识别', icon: Mic, keywords: '头脑风暴 豆包 ASR API Key' },
  { id: 'runtime', group: '功能', label: '高级设置', icon: Settings, keywords: '工程与运行时 引擎路径 Codex 内核 自编译 本机安装 本地 CLI codex_harness codex.exe CODEX_HOME 自动加载 联网搜索 跟进方式 引导 排队' },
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
  const [showPaths, setShowPaths] = useState(false)
  const [kernel, setKernel] = useState(initial.codexKernel)
  const [installedPath, setInstalledPath] = useState('')
  const [codexBinary, setCodexBinary] = useState(initial.codexBinaryPath)
  const [codexHome, setCodexHome] = useState(initial.codexHomePath)
  const [webSearch, setWebSearch] = useState(initial.webSearch ?? false)
  const [auto, setAuto] = useState(initial.autoStartRuntime)
  const [queueFollowUps, setQueueFollowUps] = useState(initial.queueFollowUps)
  const [asrKey, setAsrKey] = useState(initial.doubaoAsrApiKey)
  const chat = useAppStore(activeConversation)
  const history = !!chat?.messages.length && chat.codexKernel !== kernel
  const canLoad = tab === 'runtime' && !history
  const installed = kernel === 'installed'

  useEffect(() => {
    if (tab !== 'runtime' || !installed) return
    let cancelled = false
    setInstalledPath('')
    void window.api.detectCodexBinary('installed').then(
      path => { if (!cancelled) setInstalledPath(path) },
      error => { if (!cancelled) setNotice({ tab, text: error.message, error: true }) },
    )
    return () => { cancelled = true }
  }, [tab, installed])

  const page = pages.find((item) => item.id === tab)!
  const keyword = query.trim().toLowerCase()
  const matches = pages.filter((item) =>
    `${item.group} ${item.label} ${item.keywords}`.toLowerCase().includes(keyword),
  )
  const statusLabel = { ready: '已就绪', failed: '失败', idle: '未加载' }[runtimeStatus]

  function selectPage(item: Page) {
    if (item.id === 'runtime' && /codex|cli|路径/.test(keyword)) setShowPaths(true)
    setTab(item.id)
    setQuery('')
    setNotice(undefined)
    if (scroll.current) scroll.current.scrollTop = 0
  }

  const patch = {
    voice: { doubaoAsrApiKey: asrKey },
    runtime: {
      codexKernel: kernel,
      ...(!installed && { codexBinaryPath: codexBinary, codexHomePath: codexHome }),
      autoStartRuntime: auto,
      queueFollowUps,
      webSearch,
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
    if (tab !== 'voice' && tab !== 'runtime') return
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
      if (tab === 'runtime') useAppStore.setState({
        runtimeStatus: snapshot.runtimeStatus, webSearch: snapshot.webSearch, codexKernel: snapshot.codexKernel,
      })
      if (tab === 'voice') setAsrKey(snapshot.doubaoAsrApiKey)
      if (action === 'reload' && snapshot.runtimeStatus !== 'ready') {
        setNotice({ tab, text: '配置已保存，引擎未就绪', error: true })
      } else {
        setNotice({ tab, text: action === 'stop' ? '引擎已停止' : '已保存' })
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
        {['通用', '功能'].map((group) => {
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
        <Activity mode={tab === 'directories' ? 'visible' : 'hidden'}>
          <DirectorySettingsPanel />
        </Activity>
        <Activity mode={tab === 'models' ? 'visible' : 'hidden'}>
          <LlmProviderSettings />
        </Activity>
        <Activity mode={tab === 'cloud' ? 'visible' : 'hidden'}>
          <CloudSettingsPanel />
        </Activity>
        {tab === 'runtime' && (
          <div className="settings-card">
            <header>
              <div>
                <h2>本机 AI 引擎</h2>
                <p>切换内核仅影响新对话和未发送的草稿，历史对话继续使用原内核。</p>
              </div>
              {kernel === initial.codexKernel && <span className={`status-chip ${runtimeStatus}`}>{statusLabel}</span>}
            </header>
            <div className="settings-row">
              <span>
                <strong>Codex 内核</strong>
                <span className="settings-description">{installed ? '使用本机 Codex 的登录和默认模型。' : '使用「模型配置」中的服务和密钥。'}</span>
              </span>
              <div className="provider-options" role="group" aria-label="Codex 内核">
                {(['custom', 'installed'] as const).map(value => (
                  <button type="button" key={value} className="outline-btn" disabled={busy} aria-pressed={kernel === value}
                    onClick={() => {
                      if (kernel === value) return
                      setKernel(value)
                      setNotice(undefined)
                    }}>
                    {kernel === value && <Check size={14} />}
                    {value === 'custom' ? '自编译' : '本机 Codex'}
                  </button>
                ))}
              </div>
            </div>
            <div className="settings-row">
              <span>
                <strong>跟进方式</strong>
                <span className="settings-description">回复过程中，按 Enter {queueFollowUps ? '排队到下一轮，按 Tab 引导当前回复' : '引导当前回复，按 Tab 排队到下一轮'}。</span>
              </span>
              <div className="provider-options" role="group" aria-label="跟进方式">
                {[false, true].map(queue => (
                  <button type="button" key={String(queue)} className="outline-btn" disabled={busy}
                    aria-pressed={queueFollowUps === queue} onClick={() => setQueueFollowUps(queue)}>
                    {queueFollowUps === queue && <Check size={14} />}
                    {queue ? '排队' : '引导'}
                  </button>
                ))}
              </div>
            </div>
            <label className="settings-row">
              <span>
                <strong>自动加载</strong>
                <span className="settings-description">启动应用时自动加载 AI 引擎。</span>
              </span>
              <input type="checkbox" role="switch" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            </label>
            <label className="settings-row">
              <span><strong>联网搜索</strong><span className="settings-description">
                {initial.searchAllowed === false ? '组织配置已关闭联网搜索。' : '用于普通对话的引擎搜索工具，会议中始终关闭。'}
              </span></span>
              <input type="checkbox" aria-label="联网搜索" checked={webSearch} disabled={busy || initial.searchAllowed === false}
                onChange={e => setWebSearch(e.target.checked)} />
            </label>
          </div>
        )}
        {(tab === 'runtime' || tab === 'voice') && (
          <div className="settings-card">
            {tab === 'runtime' && installed && (
              <div className="path-field">
                <label htmlFor="installed-codex">本机 Codex 路径</label>
                <div className="path-row">
                  <input id="installed-codex" readOnly title={installedPath} value={installedPath} placeholder="自动检测本机安装位置" />
                </div>
              </div>
            )}
            {tab === 'runtime' && !installed && (
              <>
                <button type="button" className="engine-paths" aria-expanded={showPaths} onClick={() => setShowPaths(!showPaths)}>
                  引擎路径<ChevronDown size={16} />
                </button>
                <p>通常无需修改。仅在安装位置变更或调试时展开。</p>
                {showPaths && <>
                  <PathField label="Codex CLI（codex.exe）" file value={codexBinary} onChange={setCodexBinary}>
                    <button type="button" className="outline-btn" disabled={busy} onClick={() => apply('detect')}>
                      探测构建产物
                    </button>
                  </PathField>
                  <PathField label="CODEX_HOME" value={codexHome} onChange={setCodexHome} />
                </>}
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
                  description="用于语音转写，清空并保存可移除密钥。"
                  type="password"
                  value={asrKey}
                  disabled={busy}
                  onChange={(e) => setAsrKey(e.target.value)}
                  placeholder="输入 API Key"
                />
              </>
            )}
            {tab === 'runtime' && history && <p>当前对话保留原内核。保存后发起新对话即可使用所选内核。</p>}
            {notice?.tab === tab && notice.error && <p className="settings-error" role="alert">{notice.text}</p>}
            <footer className="settings-actions">
              {notice?.tab === tab && !notice.error && <span className="status-chip ready" role="status">{notice.text}</span>}
              {tab === 'runtime' && (
                <>
                  {kernel === initial.codexKernel && runtimeStatus !== 'idle' && (
                    <button type="button" className="danger-btn" disabled={busy} title="停止全部已加载的引擎" onClick={() => apply('stop')}>
                      停止引擎
                    </button>
                  )}
                  {canLoad && <button type="button" className="outline-btn" disabled={busy} onClick={() => apply('save')}>保存</button>}
                </>
              )}
              <button type="button" className="accent-btn" disabled={busy} onClick={() => apply(canLoad ? 'reload' : 'save')}>
                {canLoad ? '保存并加载' : '保存'}
              </button>
            </footer>
          </div>
        )}
      </section>
    </AppDialog>
  )
}
