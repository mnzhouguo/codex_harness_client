import { useState } from 'react'
import type { LlmProvider } from '@shared/models/llm_provider'
import { SettingsField } from './SettingsField'
import { useAppStore } from '../../stores/app_store'
import { ModelPicker } from '../conversation/ModelPicker'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

export function LlmProviderSettings() {
  const providers = useAppStore((s) => s.llmProviders)
  const activeId = useAppStore((s) => s.activeProviderId)
  const [selectedId, setSelectedId] = useState(activeId)
  const [showKey, setShowKey] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, Partial<LlmProvider>>>({})
  const provider = providers.find((p) => p.id === selectedId) ?? providers[0]
  if (!provider) return null
  const selected = { ...provider, ...drafts[provider.id] }
  const edit = (patch: Partial<LlmProvider>) => {
    setDrafts((prev) => ({ ...prev, [provider.id]: { ...prev[provider.id], ...patch } }))
  }
  const setModel = (defaultModel: string) => edit({ defaultModel })
  const active = providers.find((item) => item.id === activeId)
  return (
    <>
      <div className="settings-card">
        <div className="settings-row">
          <div>
            <h2>模型提供商</h2>
            <p>{active ? `当前使用 ${active.name}` : '选择模型服务'}</p>
          </div>
          <div className="provider-options">
            {providers.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-label={p.id === activeId ? `${p.name} · 当前` : p.name}
                aria-pressed={p.id === selected.id}
                className="outline-btn"
                onClick={() => {
                  setSelectedId(p.id)
                  setShowKey(false)
                }}
              >
                {p.id === selected.id && <WorkspaceIcon name="check" />}
                {p.name}
              </button>
            ))}
            <button type="button" className="outline-btn">
              <WorkspaceIcon name="plus" size={14} /> 新增
            </button>
          </div>
        </div>
      </div>
      <div className="settings-card">
        <header>
          <div>
            <h2>{selected.name}</h2>
            <p>{selected.wireApi === 'responses'
              ? 'Responses 协议，适用于 Codex CLI 和 NAR。'
              : 'Chat Completions 协议，仅适用于 NAR。'}</p>
          </div>
        </header>
        <SettingsField
          label="服务地址"
          description={selected.id === 'deepseek' ? '官方地址，不可修改。' : '模型服务的 Base URL'}
          readOnly={selected.id === 'deepseek'}
          value={selected.baseUrl}
          onChange={(e) => edit({ baseUrl: e.target.value })}
        />
        <SettingsField
          label="API Key"
          description={`环境变量 ${selected.envKey}`}
          type={showKey ? 'text' : 'password'}
          value={selected.apiKey}
          onChange={(e) => edit({ apiKey: e.target.value })}
          placeholder={selected.envKey}
          suffix={
            <button type="button" className="ghost" title={showKey ? '隐藏密钥' : '显示密钥'} onClick={() => setShowKey(!showKey)}>
              <WorkspaceIcon name={showKey ? 'eyeOff' : 'eye'} />
            </button>
          }
        />
        <SettingsField
          label="默认模型"
          description="输入模型 ID 或从列表中选择。"
          value={selected.defaultModel}
          onChange={(e) => setModel(e.target.value)}
          suffix={<ModelPicker iconOnly providerId={provider.id} value={selected.defaultModel} onPick={setModel} />}
        />
        <footer className="settings-actions">
          <button type="button" className="outline-btn">探测模型</button>
          {selected.id !== activeId && <button type="button" className="outline-btn">设为当前</button>}
          <button type="button" className="accent-btn">保存此提供商</button>
        </footer>
      </div>
    </>
  )
}
