import { useLayoutEffect, useRef, useState } from 'react'
import { Pencil } from 'lucide-react'
import type { UserBlock } from '@core/conversation_surface'
import { openDeliveryFile, useAppStore } from '../../stores/app_store'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { readQuotes } from '../preview/reading'
import { QuotedMessage } from './ReaderLink'
import { CopyButton } from './ReplyTools'
import { SkillTag, SkillText, skillDraft } from './SkillTag'

export function UserMessage({ block, conversationId, running }: {
  block: UserBlock
  conversationId?: string | null
  running: boolean
}) {
  const { item, label } = block
  const { body } = readQuotes(label)
  const prefix = label.slice(0, label.length - body.length)
  const [edit, setEdit] = useState<ReturnType<typeof skillDraft> | null>(null)
  const editedText = edit ? [...edit.skillRefs, edit.text].filter(Boolean).join(' ') : ''
  const [long, setLong] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const bubble = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const editing = edit !== null

  useLayoutEffect(() => {
    if (editing) {
      editor.current?.focus({ preventScroll: true })
      editor.current?.setSelectionRange(body.length, body.length)
      editor.current?.scrollIntoView?.({ block: 'nearest' })
      return
    }
    const el = bubble.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => setLong(el.scrollHeight > parseFloat(getComputedStyle(el).lineHeight) * 10 + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [body, editing])

  function send() {
    if (running || !conversationId || !edit || !editedText.trim()) return
    setEdit(null)
    const text = prefix + editedText
    void window.api.send(conversationId, text, item.paths).catch(error => {
      const { drafts, editDraft } = useAppStore.getState()
      const draft = drafts[conversationId]
      editDraft(conversationId, {
        text: [draft?.text, prefix + edit.text].filter(Boolean).join('\n'),
        skillRefs: [...new Set([...(draft?.skillRefs ?? []), ...edit.skillRefs])],
        files: [...new Set([...(draft?.files ?? []), ...item.paths])],
        error: String(error),
      })
    })
  }

  return (
    <div id={'msg-' + item.id} className="user-turn" data-editing={editing || undefined}>
      {item.paths.map(path => (
        <button className="attach-chip" key={path} title={path}
          onClick={() => void openDeliveryFile(conversationId ?? null, path, undefined, true)}>
          <FileTypeIcon path={path} />
          <span>{path.split(/[\\/]/).pop()}</span>
        </button>
      ))}
      {prefix && <QuotedMessage text={prefix} />}
      {editing ? (
        <div className="message-editor">
          {edit.skillRefs.map(token => <SkillTag key={token} token={token} onRemove={() => {
            setEdit({ ...edit, skillRefs: edit.skillRefs.filter(ref => ref !== token) })
            editor.current?.focus()
          }} />)}
          <textarea ref={editor} aria-label="编辑消息" value={edit.text} onChange={e => setEdit({ ...edit, text: e.target.value })}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Escape') setEdit(null)
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }} />
          <div>
            <CopyButton label="复制编辑后的文本" text={editedText} />
            <button onClick={() => setEdit(null)}>取消</button>
            <button className="edit-send" disabled={running || !editedText.trim() || !conversationId} onClick={send}>作为新的追问发送</button>
          </div>
        </div>
      ) : body && (
        <div className="user-bubble">
          <div ref={bubble} className="user-text" data-expanded={expanded}><SkillText text={body} /></div>
          {long && <button className="show-message" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? '收起' : '显示更多'}
          </button>}
        </div>
      )}
      {!editing && item.text && label === item.text && (
        <div className="answer-actions">
          <CopyButton text={body || item.text} label="复制消息" />
          {body && !running && <button title="编辑消息" aria-label="编辑消息" onClick={() => setEdit(skillDraft(body))}>
            <Pencil size={15} />
          </button>}
        </div>
      )}
    </div>
  )
}
