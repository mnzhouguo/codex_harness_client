import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { activeConversation, useAppStore } from '../../stores/app_store'
import { ConversationTurnList } from './ConversationTurnList'
import { ChatComposer } from './ChatComposer'
import { NewTaskLanding } from './NewTaskLanding'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'

export function ChatSidePane() {
  const state = useAppStore()
  const conv = activeConversation(state)
  const empty = !conv || conv.messages.length === 0
  const [draft, setDraft] = useState('')
  const [outlineHover, setOutlineHover] = useState(false)
  const [inset, setInset] = useState(28)
  const paneRef = useRef<HTMLElement>(null)
  const deliveryVisible = useAppStore((s) => s.deliveryVisible)
  const setDeliveryVisible = useAppStore((s) => s.setDeliveryVisible)
  const prompts = conv?.messages.filter((m) => m.kind === 'userText') ?? []

  useEffect(() => {
    const el = paneRef.current
    if (!el) return
    const sync = () => {
      const width = el.clientWidth
      const contentMax = empty ? 920 : 760
      setInset(Math.max(width >= 640 ? 28 : 16, (width - contentMax) / 2))
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [empty])

  return (
    <section className="chat-pane" ref={paneRef} style={{ '--chat-inset': `${inset}px` } as CSSProperties}>
      <div className="chat-head">
        <div className="chat-title">{conv?.title ?? '新建对话'}</div>
        <div className="chat-head-actions">
          {!deliveryVisible && (
            <button type="button" className="ghost deliver-btn" onClick={() => setDeliveryVisible(true)}>
              <WorkspaceIcon name="sidebarRight" size={16} />
              交付
            </button>
          )}
        </div>
      </div>
      {empty ? (
        <div className="landing-stage">
          <NewTaskLanding draft={draft} onPick={setDraft} />
        </div>
      ) : (
        <>
          <div className="turn-stage">
            <ConversationTurnList messages={conv.messages} running={state.turnRunning} conversationId={conv.id} />
            {prompts.length > 0 && (
              <div
                className={`outline-rail ${outlineHover ? 'open' : ''}`}
                onMouseEnter={() => setOutlineHover(true)}
                onMouseLeave={() => setOutlineHover(false)}
              >
                {outlineHover ? (
                  <div className="outline-pop">
                    {prompts.map((item, index) => (
                      <button
                        key={item.id}
                        type="button"
                        className={index === prompts.length - 1 ? 'active' : ''}
                        onClick={() => document.getElementById(`msg-${item.id}`)?.scrollIntoView({ block: 'center' })}
                      >
                        <span>{item.text.replace(/\s+/g, ' ').trim()}</span>
                        <i />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="outline-ticks">
                    {prompts.map((item, index) => (
                      <button
                        key={item.id}
                        type="button"
                        className={index === prompts.length - 1 ? 'active' : ''}
                        onClick={() => document.getElementById(`msg-${item.id}`)?.scrollIntoView({ block: 'center' })}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="composer-dock">
            <ChatComposer />
          </div>
        </>
      )}
    </section>
  )
}
