import { notify } from '../AppDialog'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Ellipsis, SlidersHorizontal, PanelRight, Search } from 'lucide-react'
import { activeConversation, useAppStore } from '../../stores/app_store'
import { ConversationTurnList } from './ConversationTurnList'
import { ChatComposer } from './ChatComposer'
import { NewTaskLanding } from './NewTaskLanding'

export function ChatSidePane() {
  const state = useAppStore()
  const conv = activeConversation(state)
  const [panel, show] = useState('')
  const env = conv?.environment
  const ctx = env?.project
  const save = (chatEdit: object) =>
    window.api.saveSettings({ conversationId: conv?.id, chatEdit }).catch((e) => notify(String(e)))
  useEffect(() => {
    show('')
  }, [conv?.id])
  useEffect(() => {
    if (!panel) return
    const close = (event: MouseEvent) => {
      if (!(event.target as Element).closest('.chat-pop,[aria-label="管理对话"],[title="搜索对话内容"]')) show('')
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') show('')
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', key)
    }
  }, [panel])
  const empty = !conv || conv.messages.length === 0
  const [outlineHover, setOutlineHover] = useState(false)
  const paneRef = useRef<HTMLElement>(null)
  const deliveryVisible = useAppStore((s) => s.deliveryVisible)
  const setDeliveryVisible = useAppStore((s) => s.setDeliveryVisible)
  const prompts = conv?.messages.filter((m) => m.kind === 'userText') ?? []

  return (
    <section className="chat-pane" ref={paneRef}>
      <div className={'chat-head' + (empty && !ctx ? ' blank' : '')}>
        <div className="chat-title">
          {ctx && (
            <Link
              to={
                '/projects/' + ctx.projectId + (ctx.taskId ? '?task=' + encodeURIComponent(ctx.taskId) : '')
              }
              title="返回项目工作项"
            >
              {ctx.projectTitle}
              {ctx.taskTitle && ctx.taskTitle !== conv?.title ? ' / ' + ctx.taskTitle : ''}
            </Link>
          )}
          {(!empty || ctx) && <strong title={conv?.title}>{conv?.title || '新建对话'}</strong>}
        </div>
        <div className="chat-head-actions">
          {!empty && (
            <button
              className="ghost"
              aria-expanded={panel === 'find'}
              title="搜索对话内容"
              onClick={() => show(panel === 'find' ? '' : 'find')}
            >
              <Search size={16} />
            </button>
          )}
          <button
            className="ghost"
            aria-label="查看运行环境"
            title="运行环境"
            onClick={() => {
              state.setDeliveryTab('运行环境')
              setDeliveryVisible(true)
            }}
          >
            <SlidersHorizontal size={15} />
          </button>
          <button
            className="ghost"
            aria-label="管理对话"
            onClick={() => show(panel === 'edit' ? '' : 'edit')}
            aria-expanded={panel === 'edit'}
          >
            <Ellipsis size={17} />
          </button>
          {!deliveryVisible && (
            <button
              type="button"
              className="ghost deliver-btn"
              title="交付成果"
              onClick={() => {
                state.setDeliveryTab('交付成果')
                setDeliveryVisible(true)
              }}
            >
              <PanelRight size={16} />
            </button>
          )}
        </div>
      </div>
      {panel === 'find' && (
        <aside className="chat-pop">
          <input
            autoFocus
            placeholder="搜索对话内容"
            aria-label="查找消息"
            onChange={(e) => {
              const q = e.target.value.trim().toLowerCase()
              if (q)
                Array.from(paneRef.current?.querySelectorAll('.user-bubble,.answer') ?? [])
                  .find((el) => el.textContent?.toLowerCase().includes(q))
                  ?.scrollIntoView({ block: 'center' })
            }}
          />
        </aside>
      )}
      {panel === 'edit' && (
        <aside className="chat-pop">
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void save({ title: new FormData(e.currentTarget).get('name') })
                show('')
              }}
            >
              <input name="name" required defaultValue={conv?.title} aria-label="对话名称" />
              <button>重命名</button>
            </form>
            <button onClick={() => void save({ pinned: !conv?.pinned })}>
              {conv?.pinned ? '取消置顶' : '置顶对话'}
            </button>
            <button onClick={() => void save({ archived: !conv?.archived })}>
              {conv?.archived ? '恢复对话' : '归档对话'}
            </button>
          </>
        </aside>
      )}
      {empty ? (
        <div className="landing-stage">
          <NewTaskLanding key={conv?.id} />
        </div>
      ) : (
        <>
          <div className="turn-stage">
            <ConversationTurnList
              messages={conv.messages}
              running={state.turnRunning}
              conversationId={conv.id}
            />
            {prompts.length > 1 && (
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
                        aria-label={'跳至第 ' + (index + 1) + ' 轮对话'}
                        onClick={() =>
                          document.getElementById(`msg-${item.id}`)?.scrollIntoView({ block: 'center' })
                        }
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
                        aria-label={'跳至第 ' + (index + 1) + ' 轮对话'}
                        onClick={() =>
                          document.getElementById(`msg-${item.id}`)?.scrollIntoView({ block: 'center' })
                        }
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
      <footer className="ai-note">内容由 AI 生成，请核实重要信息</footer>
    </section>
  )
}
