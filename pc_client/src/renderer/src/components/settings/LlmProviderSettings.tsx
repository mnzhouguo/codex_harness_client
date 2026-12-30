import { useState } from 'react'
import type { LlmProvider } from '@shared/models/llm_provider'
import { SettingsField } from './SettingsField'
import { useAppStore } from '../../stores/app_store'
import { ModelPicker } from '../conversation/ModelPicker'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

const empty: LlmProvider = { id: '', name: '', defaultModel: '', baseUrl: '', apiKey: '', envKey: '', wireApi: 'responses' }
export function LlmProviderSettings() {
  const providers = useAppStore(s => s.llmProviders)
  const current = useAppStore(s => s.defaultProviderId ?? s.activeProviderId)
  const encrypted = useAppStore(s => s.encryptedStorage)
  const installed = useAppStore(s => s.codexKernel === 'installed')
  const [id, select] = useState(current || providers[0]?.id || '')
  const [showKey, reveal] = useState(false)
  const [drafts, set] = useState<Record<string, Partial<LlmProvider>>>({})
  const [busy, wait] = useState(false)
  const [notice, tell] = useState('')
  const [error, fail] = useState('')
  const saved = id ? providers.find(p => p.id === id) ?? providers[0] : empty
  if (!saved) return null
  const p = { ...saved, ...drafts[id] }
  const active = providers.find(item => item.id === current)
  function change(patch: Partial<LlmProvider>) {
    fail('')
    tell('')
    set(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }
  function choose(value: string) {
    select(value)
    reveal(false)
    tell('')
    fail('')
  }
  async function apply(action: 'probe' | 'save' | 'activate') {
    wait(true)
    tell('')
    fail('')
    try {
      if (action === 'probe') {
        const models = await window.api.probeModels(p)
        change({ models, defaultModel: p.defaultModel || models[0] })
        tell('发现 ' + models.length + ' 个模型，请选择默认模型并保存。')
        return
      }
      const state = await window.api.saveSettings({ provider: p, activate: action === 'activate' })
      const next = id || state.llmProviders.at(-1)!.id
      useAppStore.setState({ llmProviders: state.llmProviders, defaultProviderId: state.defaultProviderId,
        activeProviderId: state.activeProviderId, selectedModel: state.selectedModel, modelCatalog: state.modelCatalog })
      set(prev => { const copy = { ...prev }; delete copy[id]; return copy })
      choose(next)
      tell(action === 'activate' ? '已保存并设为默认提供商' : '提供商已保存')
    } catch (e) {
      fail(e instanceof Error ? e.message : '操作失败，请检查配置')
    } finally {
      wait(false)
    }
  }

  return <>
    <div className="settings-card">
      <header>
        <div>
          <h2>模型提供商</h2>
          <p>{installed ? '此处仅配置自编译内核。新对话跟随本机 Codex 的默认模型。'
            : active ? '新对话默认使用 ' + active.name + '，历史对话保留原来的模型。' : '请先添加一个模型服务，保存后将用于新对话。'}</p>
        </div>
        {providers.length > 0 && <button type="button" disabled={busy} className="outline-btn" onClick={() => choose('')}>新增</button>}
      </header>
      {providers.length > 0 && <div className="provider-options provider-list">
        {providers.map(item => <button type="button" key={item.id} disabled={busy}
          aria-label={item.id === current ? item.name + ' · 当前' : item.name}
          aria-pressed={item.id === id} onClick={() => choose(item.id)}>
          {item.id === current && <WorkspaceIcon name="check" size={14} />}{item.name}
        </button>)}
      </div>}
    </div>
    <div className="settings-card">
      <header><div>
        <h2>{id ? p.name || saved.name : '新增提供商'}</h2>
        <p>使用 Responses 协议。{encrypted === false ? '浏览器开发模式仅在本次服务运行期间保留密钥。' : '密钥由本机系统加密保存。'}</p>
      </div></header>
      <SettingsField label="提供商名称" description="用于区分不同服务。" disabled={busy} value={p.name} onChange={e => change({ name: e.target.value })} />
      <SettingsField label="服务地址" description="填写 API 根地址，变更后需重新输入密钥。"
        disabled={busy} value={p.baseUrl} onChange={e => change({ baseUrl: e.target.value, models: [],
          ...(p.apiKey === '••••••••' && { apiKey: '' }) })} />
      <SettingsField label="API Key" description="使用该服务提供的密钥。"
        type={showKey ? 'text' : 'password'} autoComplete="off" value={p.apiKey} disabled={busy}
        onFocus={e => { if (p.apiKey === '••••••••') e.target.select() }}
        onChange={e => change({ apiKey: e.target.value })}
        placeholder="输入 API Key"
        suffix={<button type="button" className="ghost" title={showKey ? '隐藏密钥' : '显示密钥'} onClick={() => reveal(!showKey)}>
          <WorkspaceIcon name={showKey ? 'eyeOff' : 'eye'} />
        </button>} />
      <SettingsField label="默认模型" description="可直接填写模型 ID，或探测后从列表选择。" value={p.defaultModel} disabled={busy}
        onChange={e => change({ defaultModel: e.target.value })}
        suffix={<ModelPicker iconOnly providerId={id} options={p.models} value={p.defaultModel} onPick={defaultModel => change({ defaultModel })} />} />
      <details className="bridge-settings" key={id}>
        <summary>模型探测选项</summary>
        <SettingsField label="模型列表路径" description="相对于服务地址，仅在探测模型时使用。留空使用标准 models 接口。"
          placeholder="models" disabled={busy} value={p.catalogPath ?? ''}
          onChange={e => change({ catalogPath: e.target.value, models: [] })} />
      </details>
      {error && <p className="settings-error" role="alert">{error}</p>}
      {notice && <p className="settings-notice" role="status">{notice}</p>}
      <footer className="settings-actions">
        <button type="button" className="outline-btn" disabled={busy} onClick={() => apply('probe')}>探测模型</button>
        {current && id !== current && <button type="button" className="outline-btn" disabled={busy} onClick={() => apply('activate')}>设为当前</button>}
        <button type="button" className="accent-btn" disabled={busy} onClick={() => apply(current ? 'save' : 'activate')}>
          {current ? '保存此提供商' : '保存并设为默认'}
        </button>
      </footer>
    </div>
  </>
}
