import { useMemo, useState } from 'react'
import { useAppStore } from '../../stores/app_store'
import { ModelPicker } from '../conversation/ModelPicker'
import { MaterialIcon } from '../ui/MaterialIcon'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

export function LlmProviderSettings() {
  const providers = useAppStore((s) => s.llmProviders)
  const activeId = useAppStore((s) => s.activeProviderId)
  const [selectedId, setSelectedId] = useState(activeId)
  const [showKey, setShowKey] = useState(false)
  const selected = useMemo(
    () => providers.find((p) => p.id === selectedId) ?? providers[0],
    [providers, selectedId],
  )
  const [model, setModel] = useState(selected?.defaultModel ?? '')
  if (!selected) return null
  return (
    <div className="provider-settings">
      <p className="footnote">预置 Talkweb、DeepSeek（均支持 Codex responses 与 NAR）。点「设为当前」后全局生效。</p>
      <div className="chip-row">
        {providers.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`chip ${p.id === selectedId ? 'selected' : ''}`}
            onClick={() => {
              setSelectedId(p.id)
              setModel(p.defaultModel)
            }}
          >
            {p.id === selectedId && <MaterialIcon name="check" size={14} />}
            {p.id === activeId ? `${p.name} · 当前` : p.name}
          </button>
        ))}
        <button type="button" className="chip">
          <WorkspaceIcon name="plus" size={14} /> 新增
        </button>
      </div>
      <label className="float-field">
        <span>Base URL</span>
        <input readOnly={selected.id === 'deepseek'} defaultValue={selected.baseUrl} />
        {selected.id === 'deepseek' && <small>官方地址，不可改</small>}
      </label>
      <label className="float-field">
        <span>API Key</span>
        <div className="suffix-field">
          <input type={showKey ? 'text' : 'password'} defaultValue={selected.apiKey} placeholder={selected.envKey} />
          <button type="button" className="ghost suffix-btn" title={showKey ? '隐藏密钥' : '显示密钥'} onClick={() => setShowKey((v) => !v)}>
            <WorkspaceIcon name={showKey ? 'eyeOff' : 'eye'} size={16} />
          </button>
        </div>
      </label>
      <label className="float-field">
        <span>默认模型</span>
        <div className="suffix-field">
          <input value={model} onChange={(e) => setModel(e.target.value)} />
          <div className="suffix-btn">
            <ModelPicker iconOnly value={model} onPick={setModel} />
          </div>
        </div>
      </label>
      <p className="footnote">
        {selected.wireApi === 'responses'
          ? '协议：Responses · 可用于 Codex CLI 与 NAR'
          : '协议：Chat Completions · 仅 NAR（Codex 不可用）'}
      </p>
      <div className="chip-row">
        <button type="button" className="accent-btn">
          保存此提供商
        </button>
        <button type="button" className="outline-btn" disabled={selected.id === activeId}>
          {selected.id === activeId ? '已是当前' : '设为当前'}
        </button>
        <button type="button" className="outline-btn">
          探测模型
        </button>
      </div>
    </div>
  )
}
