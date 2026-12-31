import { promptLabel } from '@core/conversation_surface'
import { readQuotes } from '../preview/reading'
import { notify } from '../AppDialog'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Bookmark,
  Ellipsis,
  SlidersHorizontal,
  PanelRight,
  Search,
  List,
  ChevronUp,
  ChevronDown,
  X,
} from 'lucide-react'
import { activeConversation, useAppStore } from '../../stores/app_store'
import { ConversationTurnList } from './ConversationTurnList'
import { ChatComposer } from './ChatComposer'
import { NewTaskLanding } from './NewTaskLanding'
import { skillNames } from './SkillTag'

export function ChatSidePane() {
  const state = useAppStore()
  const conv = activeConversation(state)
  const title = skillNames(conv?.title || '新建对话')
  const [panel, show] = useState('')
  const env = conv?.environment
  const ctx = env?.project
  const save = (chatEdit: object) =>
    window.api.saveSettings({ conversationId: conv?.id, chatEdit }).catch((e) => notify(String(e)))
  useEffect(() => {
    if (!panel) return
    const close = (event: MouseEvent) => {
      if (!(event.target as Element).closest('.chat-pop,.chat-head-actions')) show('')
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
  const empty = !conv?.messages.length
  const [query, setQuery] = useState('')
  const [match, setMatch] = useState(0)
  const [count, setCount] = useState(0)
  const paneRef = useRef<HTMLElement>(null)
  const deliveryVisible = useAppStore((s) => s.deliveryVisible)
  const setDeliveryVisible = useAppStore((s) => s.setDeliveryVisible)
  const prompts = conv?.messages.flatMap((item, i, all) =>
    item.kind === 'userText' ? [{ item, label: promptLabel(item, all[i + 1]) }] : []) ?? []

  useEffect(() => {
    show('')
    setQuery('')
    setMatch(0)
  }, [conv?.id])

  useEffect(() => {
    if (empty) return
    const find = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && !document.querySelector('.dialog-mask')) {
        event.preventDefault()
        show('find')
        paneRef.current?.querySelector<HTMLInputElement>('[aria-label="查找消息"]')?.select()
      }
    }
    window.addEventListener('keydown', find)
    return () => window.removeEventListener('keydown', find)
  }, [empty])

  useEffect(() => {
    const key = query.trim().toLowerCase()
    if (!key || panel !== 'find') {
      if (count) setCount(0)
      return
    }
    const rows = paneRef.current?.querySelectorAll('.user-bubble,.answer > .md-body,.commentary,.turn-status,.turn-skill,[data-activity-text]')
    const matches = Array.from(rows ?? []).filter((el) =>
      el.textContent?.toLowerCase().includes(key) || el.getAttribute('data-activity-text')?.toLowerCase().includes(key))
    setCount(matches.length)
    const current = matches[match] ?? matches[0]
    if (!current) return
    if (match >= matches.length) setMatch(0)
    current.closest('.turn-progress')?.querySelector<HTMLButtonElement>('.turn-duration[aria-expanded=false]')?.click()
    if (!current.textContent?.toLowerCase().includes(key))
      current.querySelector<HTMLButtonElement>('.activity-l1[aria-expanded=false]')?.click()
    const frame = requestAnimationFrame(() => {
      const line = Array.from(current.querySelectorAll('.activity-l2')).find(el => el.textContent?.toLowerCase().includes(key))
      const target = line ?? current
      target.classList.add('found-message')
      target.scrollIntoView({ block: 'center' })
    })
    return () => {
      cancelAnimationFrame(frame)
      current.classList.remove('found-message')
      current.querySelector('.found-message')?.classList.remove('found-message')
    }
  }, [query, match, panel, conv?.messages])
  const step = (direction: number) => count && setMatch((match + direction + count) % count)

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
          {(!empty || ctx) && <strong title={title}>{title}</strong>}
        </div>
        <div className="chat-head-actions">
          {prompts.length > 1 && (
            <button
              className="ghost"
              title="对话目录"
              aria-expanded={panel === 'outline'}
              onClick={() => show(panel === 'outline' ? '' : 'outline')}
            >
              <List size={17} />
            </button>
          )}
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
              show('')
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
                show('')
                state.setDeliveryTab('交付成果')
                setDeliveryVisible(true)
              }}
            >
              <PanelRight size={16} />
              <span>交付成果{state.deliveredFiles.length ? ' · ' + state.deliveredFiles.length : ''}</span>
            </button>
          )}
        </div>
      </div>
      {panel === 'outline' && (
        <aside className="chat-pop outline-pop" aria-label="对话目录">
          {prompts.map(({ item, label }, index) => (
            <button
              key={item.id}
              type="button"
              aria-label={'跳至第 ' + (index + 1) + ' 轮对话'}
              onClick={() => {
                document.getElementById('msg-' + item.id)?.scrollIntoView({ block: 'start' })
                show('')
              }}
            >
              <span>{item.bookmarked ? <Bookmark size={13} fill="currentColor" aria-label="已加书签" /> : index + 1}</span>
              <span>{skillNames(readQuotes(label).body.trim()) || item.paths[0]?.split(/[\\/]/).pop() || '附件'}</span>
            </button>
          ))}
        </aside>
      )}
      {panel === 'find' && (
        <aside className="chat-pop chat-search">
          <Search size={15} />
          <input
            autoFocus
            placeholder="搜索对话内容"
            aria-label="查找消息"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setMatch(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') step(e.shiftKey ? -1 : 1)
            }}
          />
          <small role="status">{query.trim() && (count ? match + 1 + ' / ' + count : '未找到')}</small>
          <button disabled={!count} title="上一条" onClick={() => step(-1)}>
            <ChevronUp size={16} />
          </button>
          <button disabled={!count} title="下一条" onClick={() => step(1)}>
            <ChevronDown size={16} />
          </button>
          <button title="关闭查找" onClick={() => show('')}>
            <X size={15} />
          </button>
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
