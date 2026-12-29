import { Check, ChevronDown, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { approvalModes, type ApprovalMode, type Conversation } from '@shared/models/conversation'
import { useAppStore } from '../../stores/app_store'
import { ask, notify } from '../AppDialog'

export function ApprovalPicker({ chat }: { chat: Conversation }) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const running = useAppStore(s => s.turnRunning)
  const restricted = useAppStore(s => s.ontologyAvailable) && !chat.ontologyOptOut
  const [saving, setSaving] = useState(false)
  const mode = chat.approvalMode ?? 'ask'
  const name = restricted ? '本地只读' : approvalModes[mode].name
  const full = !restricted && mode === 'full'
  const lock = restricted ? '项目本体模式下，本地文件只读。切换到「文件工具」后可更改审批方式。'
    : running ? '本轮结束后可更改审批方式。' : ''

  async function select(next: ApprovalMode) {
    menu.current?.hidePopover()
    if (next === mode || lock || saving) return
    if (next === 'full' && !(await ask({
      title: '开启完全访问权限？',
      message: '当前对话可直接执行命令、修改工作区以外的文件并访问网络，可能造成数据丢失或泄露。仅在信任任务和文件来源时开启。重启客户端后恢复「请求批准」。',
      action: '开启完全访问权限', danger: true,
    }))) return
    setSaving(true)
    try {
      const snapshot = await window.api.saveSettings({ conversationId: chat.id, approvalMode: next })
      useAppStore.getState().hydrate(snapshot)
    } catch (error) {
      notify(String(error), '无法更改审批方式')
    } finally {
      setSaving(false)
    }
  }

  return <>
    <button type="button" className="permission" popoverTarget={id} aria-haspopup="menu"
      title={lock || '选择审批方式'} aria-label={'审批方式，' + name} data-full={full} disabled={saving}>
      {full ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />}
      {name}<ChevronDown size={12} />
    </button>
    <div id={id} ref={menu} popover="auto" className="approval-menu" role="menu" aria-label="审批方式"
      onToggle={event => {
        if (event.newState === 'open') menu.current?.querySelector<HTMLButtonElement>('[aria-checked=true]:enabled')?.focus()
      }}
      onKeyDown={event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]:enabled'))
        if (!items.length) return
        event.preventDefault()
        const index = items.indexOf(event.target as HTMLButtonElement)
        items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
      }}>
      <header>
        如何批准当前对话的操作？
        <button type="button" role="menuitem" onClick={() => {
          menu.current?.hidePopover()
          notify('「请求批准」和「帮我批准」允许在工作区内读写文件。命令需要联网或写入其他目录时，由你或审查模型决定是否允许。「完全访问权限」会解除这些限制。审批方式只影响当前对话，不改变团队权限或项目变更确认流程。', '关于审批方式')
        }}>了解更多</button>
      </header>
      {lock && <p>{lock}</p>}
      {(Object.keys(approvalModes) as ApprovalMode[]).map(key => (
        <button type="button" key={key} role="menuitemradio" disabled={!!lock}
          aria-checked={!restricted && mode === key} aria-label={approvalModes[key].name}
          data-full={key === 'full'} onClick={() => void select(key)}>
          <span>{approvalModes[key].name}<small>{approvalModes[key].hint}</small></span>
          {!restricted && mode === key && <Check size={16} />}
        </button>
      ))}
    </div>
  </>
}
