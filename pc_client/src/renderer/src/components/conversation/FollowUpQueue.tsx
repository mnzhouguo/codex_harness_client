import { useState } from 'react'
import { ArrowUp, GripVertical, Pencil, X } from 'lucide-react'
import type { RunTarget } from '@shared/models/conversation'
import type { QueuedMessage } from '@shared/models/message'
import { useAppStore } from '../../stores/app_store'

export function FollowUpQueue({ target, messages }: { target: RunTarget; messages: QueuedMessage[] }) {
  const [moving, setMoving] = useState<{ id: string; to: number } | null>(null)
  const [preview, setPreview] = useState('')
  const [pending, setPending] = useState('')
  const id = target.conversationId
  const report = (error: unknown) => useAppStore.getState().editDraft(id, { error: String(error) })
  const order = messages.slice()
  if (moving) {
    const from = order.findIndex(item => item.id === moving.id)
    if (from >= 0) order.splice(moving.to, 0, ...order.splice(from, 1))
  }

  function drop() {
    if (moving) void window.api.changeQueue(target, { kind: 'move', ...moving }).catch(report)
    setMoving(null)
  }

  async function take(item: QueuedMessage, action: 'edit' | 'remove' | 'steer') {
    setPending(item.id)
    try {
      await window.api.changeQueue(target, { kind: 'remove', id: item.id })
      if (action === 'remove') return
      if (action === 'steer') {
        try {
          await window.api.steer(target, item.text)
          return
        } catch (error) { report(error) }
      }
      const { drafts, activeId, editDraft } = useAppStore.getState()
      editDraft(id, { text: [drafts[id]?.text, item.text].filter(Boolean).join('\n') })
      if (activeId === id) document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
    } catch (error) { report(error) }
    finally { setPending('') }
  }

  return (
    <div className="follow-up-queue" role="group" aria-label="排队消息">
      {order.map((item, index) => (
        <div className="queued-row" key={item.id} data-picked={moving?.id === item.id}
          onDragOver={e => {
            if (!moving) return
            e.preventDefault()
            if (index !== moving.to) setMoving({ ...moving, to: index })
          }}
          onDrop={e => { e.preventDefault(); drop() }}>
          <button className="queue-handle" draggable aria-label={'调整队列中第 ' + (index + 1) + ' 条消息的顺序'}
            aria-pressed={moving?.id === item.id}
            title="拖动排序，或按空格键拾起、方向键移动、空格键放下"
            onDragStart={e => {
              e.dataTransfer.effectAllowed = 'move'
              setMoving({ id: item.id, to: index })
            }}
            onDragEnd={() => setMoving(null)}
            onKeyDown={e => {
              if (e.key === 'Escape') setMoving(null)
              if (e.key === ' ') {
                e.preventDefault()
                if (moving) drop()
                else setMoving({ id: item.id, to: index })
              }
              if (moving && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
                e.preventDefault()
                const to = moving.to + (e.key === 'ArrowUp' ? -1 : 1)
                if (to >= 0 && to < order.length) setMoving({ ...moving, to })
              }
            }}><GripVertical size={15} /></button>
          <button className="queue-preview" aria-expanded={preview === item.id}
            onClick={() => setPreview(item.id === preview ? '' : item.id)}>{item.text}</button>
          <button title="引导" disabled={!!pending} onClick={() => take(item, 'steer')}><ArrowUp size={15} /></button>
          <button title="编辑消息" disabled={!!pending} onClick={() => take(item, 'edit')}><Pencil size={14} /></button>
          <button title="从队列移除" disabled={!!pending} onClick={() => take(item, 'remove')}><X size={15} /></button>
        </div>
      ))}
    </div>
  )
}
