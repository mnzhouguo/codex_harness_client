import { ArrowUpRight, Link2, LoaderCircle, Network, RotateCcw, Search, X } from 'lucide-react'
import { useState } from 'react'
import { chatConnectors } from '@shared/models/connectors'
import type { Conversation } from '@shared/models/conversation'
import { useAppStore } from '../../stores/app_store'
import { notify } from '../AppDialog'

export function ConnectorPicker({ chat, close }: { chat: Conversation; close: () => void }) {
  const work = useAppStore(s => s.work)
  const base = useAppStore(s => s.cloudBaseUrl)
  const running = useAppStore(s => s.turnRunning)
  const [saving, setSaving] = useState('')
  const [query, setQuery] = useState('')
  const personal = !chat.environment.project
  const options = personal
    ? (work.projects ?? []).flatMap(p => chatConnectors(work, chat, p.id).map(item => ({ item, project: p })))
    : chatConnectors(work, chat).map(item => ({ item, project: undefined }))
  const search = query.trim().toLowerCase()
  const matches = options.filter(({ item, project }) =>
    [item.name, project?.title, item.description].some(value => value?.toLowerCase().includes(search)))
  const empty = work.error ? '无法读取授权，请刷新项目' :
    personal && chat.messages.length ? '请在新对话或项目对话中选择连接器' :
    options.length ? '没有匹配的连接器' : '暂无已授权的连接器'

  async function change(connector: string, enabled?: boolean, connectorProject?: string) {
    setSaving(connector)
    try {
      const state = await window.api.saveSettings({ conversationId: chat.id, connector, enabled, connectorProject })
      const store = useAppStore.getState()
      if (store.activeId === chat.id) store.hydrate(state)
      if (connectorProject) setQuery('')
    } catch (error) {
      notify(String(error), '无法更改连接器')
    } finally { setSaving('') }
  }

  return <>
    <label className="connector-search">
      <Search size={16} />
      <input aria-label="搜索连接器" placeholder="搜索连接器" value={query}
        onChange={e => setQuery(e.target.value)} onKeyDown={e => {
          if (e.key === 'Escape' && query) {
            e.preventDefault()
            e.stopPropagation()
            setQuery('')
          }
        }} />
      {query && <button type="button" aria-label="清空搜索" onClick={() => setQuery('')}><X size={14} /></button>}
    </label>
    {running && <p className="tool-hint">本轮结束后可更改</p>}
    {personal && !!matches.length && <p className="tool-hint">连接后进入对应项目对话</p>}
    <div className="tool-options">
      {!matches.length && <p className="tool-empty" role="status">{empty}</p>}
      {matches.map(({ item, project }) => {
        const { id, name, ready, enabled, linked, autoEnable, selected } = item
        const hint = project?.title || (selected !== undefined ? '手动选择' :
          linked ? chat.environment.expertRole + ' · 已关联' : autoEnable ? '项目默认启用' : '当前项目已授权')
        return <div className="connector-row" key={(project?.id ?? '') + id}>
          <button type="button" className="connector-option" role={project ? 'button' : 'switch'}
            aria-checked={project ? undefined : enabled} aria-label={project ? '连接' + name + ' · ' + project.title : name}
            title={[name, hint, item.description].filter(Boolean).join(' · ')}
            disabled={!ready || !!saving || running} onClick={() => void change(id, !!project || !enabled, project?.id)}>
            <span className="connector-icon" aria-hidden="true"
              style={item.projectContext ? undefined : { backgroundColor: 'hsl(' + ((name.codePointAt(0) ?? 0) * 137 % 360) + ' 63% 44%)' }}>
              {item.projectContext ? <Network size={13} /> : Array.from(name)[0]}
            </span>
            <span className="connector-name">{name}{project && <small>{project.title}</small>}</span>
            {saving === id ? <LoaderCircle className="connector-spinner" size={16} aria-label="正在保存" /> :
              !ready ? <small>待配置</small> :
              project ? <small className="connector-connect"><Link2 size={13} />连接</small> :
              <span className="connector-switch" />}
          </button>
          {!project && selected !== undefined && <button className="connector-reset" type="button"
            title="恢复默认" aria-label={'恢复默认 · ' + name} disabled={running || !!saving}
            onClick={() => void change(id)}><RotateCcw size={13} /></button>}
        </div>
      })}
    </div>
    {base && <div className="connector-footer">
      <a href={new URL('/agent/connectors', base).href} target="_blank" rel="noopener noreferrer" onClick={close}>
        <ArrowUpRight size={16} />管理连接器
      </a>
    </div>}
  </>
}
