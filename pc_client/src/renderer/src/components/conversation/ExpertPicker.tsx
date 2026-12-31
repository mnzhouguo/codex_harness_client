import { Bot, Check, CircleOff } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { Conversation } from '@shared/models/conversation'
import { useAppStore } from '../../stores/app_store'
import { MaterialIcon } from '../ui/MaterialIcon'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { ToolOption } from './ToolOption'
import { moveToolFocus, ToolSearch } from './ToolSearch'

type Props = { chat: Conversation; skillCount: number }

export function ExpertPicker({ chat, skillCount, close, autoFocus }: Props & {
  close: () => void
  autoFocus?: boolean
}) {
  const work = useAppStore(s => s.work)
  const local = useAppStore(s => s.localWorkspace)
  const { project, expertEmployeeId, localExpert } = chat.environment
  const [query, setQuery] = useState('')
  const [checking, setChecking] = useState(false)
  const agents = work.agents?.filter(agent => project?.expertIds.includes(agent.id)) ?? []
  const options = [
    ...agents.map(agent => ({
      id: agent.id, name: agent.role, local: false,
      description: agent.responsibility?.trim() || agent.skills?.join('、') || '项目授权的企业专家',
    })),
    ...(project ? local?.items ?? [] : []).filter(item => item.kind === 'experts' && item.enabled)
      .map(item => ({ id: item.name, name: item.name, local: true, description: '本机专家 · 仅用于当前项目' })),
  ]
  const search = query.trim().toLowerCase()
  const matches = options.filter(item => [item.name, item.description].some(s => s.toLowerCase().includes(search)))
  const empty = options.length ? '没有匹配的专家' : checking ? '正在核对专家授权…'
    : !project ? '请在项目对话中选择专家' : work.error ? '暂时无法核对授权，请刷新项目'
    : project.taskId ? '当前任务没有可用专家' : '当前账号在此项目中没有可用专家'

  useEffect(() => {
    if (!project || agents.length) return
    setChecking(true)
    void window.api.workList()
      .catch(error => useAppStore.getState().editDraft(chat.id, { error: String(error) }))
      .finally(() => setChecking(false))
  }, [chat.id])

  function choose(item?: typeof options[number]) {
    close()
    const expert = item && !item.local ? item.id : ''
    const localExpert = item?.local ? item.id : undefined
    void window.api.saveSettings({ conversationId: chat.id, chatEdit: { expert, localExpert } })
      .catch(error => useAppStore.getState().editDraft(chat.id, { error: String(error) }))
  }

  return <>
    <ToolSearch label="搜索专家" query={query} setQuery={setQuery} autoFocus={autoFocus}
      onEnter={() => matches.length && choose(matches[0])} />
    <div className="tool-options tool-list" style={{ height: Math.max(1, options.length) * 53 }}>
      {!matches.length && <p className="tool-empty" role="status">{empty}</p>}
      {matches.map(item => <ToolOption key={(item.local ? 'local:' : 'cloud:') + item.id}
        id={item.id} name={item.name} description={item.description} icon={<Bot size={15} />}
        selected={item.id === (item.local ? localExpert : expertEmployeeId)} onClick={() => choose(item)} />)}
    </div>
    <div className="tool-footer">
      <button type="button" aria-label="不指定专家" aria-pressed={!expertEmployeeId && !localExpert}
        onClick={() => choose()}>
        <CircleOff size={15} />不指定专家
        <span className="expert-count">{skillCount > 0 && '当前可用技能 ' + skillCount}</span>
        {!expertEmployeeId && !localExpert && <Check size={15} />}
      </button>
    </div>
  </>
}

export function ExpertButton({ chat, skillCount }: Props) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const running = useAppStore(s => s.turnRunning)
  const { project, expertEmployeeId, localExpert, expertRole } = chat.environment
  if (!project && !expertRole) return null
  return <>
    <button type="button" className="expert-chip" title="选择本对话专家" disabled={running}
      popoverTarget={id} aria-expanded={open} aria-haspopup="true">
      <MaterialIcon name="badgeOutlined" size={16} />
      <span className="expert-label">{localExpert || expertRole?.trim() || (expertEmployeeId ? '请重新选择专家' : '选择专家')}</span>
      <WorkspaceIcon name="chevronDown" size={16} />
    </button>
    <div id={id} ref={menu} popover="auto" className="tool-menu expert-menu" role="group" aria-label="专家"
      onToggle={event => setOpen(event.newState === 'open')}
      onKeyDown={event => moveToolFocus(event, event.currentTarget)}>
      {open && <ExpertPicker chat={chat} skillCount={skillCount} autoFocus close={() => menu.current?.hidePopover()} />}
    </div>
  </>
}
