import { lastMessage } from '@shared/models/message'
import { ProjectAlert } from '../work/ProjectAlert'
import { useProjectPreferences } from '../work/projectPreferences'
import {
  Pin,
  Pencil,
  Trash2,
  ChevronRight,
  FolderClosed,
  FolderGit2,
  FolderOpen,
  Laptop,
  Loader,
  Orbit,
  MessageCirclePlus,
  Layers,
  ClipboardList,
  BookOpen,
  Lightbulb,
} from 'lucide-react'
import { ask, notify, requestText } from '../AppDialog'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useMatch, useNavigate } from 'react-router-dom'
import { hasUserMessage, openNewConversation, useAppStore } from '../../stores/app_store'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import defaultAvatar from '../../assets/default-avatar.svg'
import type { Conversation } from '@shared/models/conversation'
import { skillNames } from '../conversation/SkillTag'

function historyTitle(chat: Conversation) {
  const project = chat.environment.project
  if (!project || chat.title !== project.projectTitle) return skillNames(chat.title)
  if (project.taskTitle && project.taskTitle !== chat.title) return project.taskTitle
  const first = chat.messages.find(m => m.kind === 'userText')
  const text = skillNames(first?.text ?? '').trim().replace(/\s+/g, ' ')
  return text?.slice(0, 100) || first?.paths?.[0]?.split(/[\\/]/).pop() || '未命名对话'
}

function relativeTime(iso?: string): string {
  if (!iso) return ''
  const local = new Date(iso)
  const diff = Date.now() - local.getTime()
  const min = Math.max(0, Math.floor(diff / 60000))
  if (min < 1) return '刚刚'
  if (min < 60) return `${min}分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}小时前`
  const day = Math.floor(hr / 24)
  if (day < 7) return `${day}天前`
  return `${local.getMonth() + 1}月${local.getDate()}日`
}

function HistoryPreview({ chat, group }: { chat: Conversation; group?: string }) {
  const { cwd, project } = chat.environment
  const folder = cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop()
  const name = group || project?.projectTitle
  const title = historyTitle(chat)
  const prompt = title.endsWith('…') && skillNames(chat.messages.find(m => m.kind === 'userText')?.text ?? '')
  const heading = prompt && prompt.startsWith(title.slice(0, -1)) ? prompt.slice(0, 100) : title
  const last = lastMessage(chat.messages, m =>
    (m.kind === 'assistantText' || m.kind === 'userText') && (m.text?.trim() || m.paths?.length))
  const excerpt = (last?.kind === 'userText' ? skillNames(last.text) : last?.text)?.slice(0, 600)
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|[-*>])\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ').trim() || last?.paths[0]?.split(/[\\/]/).pop()
  return (
    <div id="history-preview" className="history-preview" role="tooltip">
      <header>
        <strong>{heading}</strong>
        <time dateTime={chat.updatedAt}>{relativeTime(chat.updatedAt)}</time>
      </header>
      {excerpt && excerpt !== heading && <p>{excerpt}</p>}
      <footer>
        {name && <div><FolderClosed /><span>{name}</span></div>}
        <div><Laptop />本地</div>
        {cwd && <div><FolderGit2 /><span>{name === folder ? cwd : folder || cwd}</span></div>}
      </footer>
    </div>
  )
}

function HistoryStatus({ stage, unread, updatedAt }: { stage?: string; unread: boolean; updatedAt: string }) {
  const running = stage === '执行中' || stage === '下轮已排队'
  if (!running && (stage || !unread)) return <span className="recent-time">{stage || relativeTime(updatedAt)}</span>
  const label = stage === '下轮已排队' ? '执行中，下轮已排队' : stage || '已完成，未读'
  return (
    <span className="recent-status" role="img" aria-label={label}>
      {running ? <Loader size={16} strokeWidth={3} className="motion-safe:animate-spin" /> : <i />}
    </span>
  )
}

export function AppSideNav({ filter, viewedId }: { filter: string; viewedId?: string | null }) {
  const [all, expand] = useState(false)
  const hideScrollbar = useRef(0)
  const [preview, setPreview] = useState<{ id: string; inGroup: boolean } | null>(null)
  const previewTimer = useRef(0)
  const hidePreview = useCallback(() => {
    window.clearTimeout(previewTimer.current)
    setPreview(null)
  }, [])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') hidePreview() }
    window.addEventListener('keydown', escape)
    window.addEventListener('blur', hidePreview)
    return () => {
      window.clearTimeout(hideScrollbar.current)
      window.clearTimeout(previewTimer.current)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('blur', hidePreview)
    }
  }, [hidePreview])
  const archive = filter === '已归档'
  const runs = useAppStore((s) => s.runStates)
  const account = useAppStore((s) => s.work.account)
  const employee = useAppStore((s) => s.work.people?.find((person) => person.id === s.work.me))
  const name = employee?.fullName?.trim() || account?.name
  const position = employee?.position?.trim() || '岗位未填写'
  const chats = useAppStore((s) => s.conversations)
  const conversations = chats
    .filter(
      (c) =>
        hasUserMessage(c) &&
        !!c.archived === archive &&
        (filter !== '执行中' || runs?.[c.id]) &&
        (filter !== '已置顶' || c.pinned),
    )
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
  const activeId = useAppStore((s) => s.activeId)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const projects = useAppStore((s) => s.work.projects) ?? []
  const { focusedId } = useProjectPreferences()
  const focused = focusedId && projects.find(p => p.id === focusedId)
  const inProjects = useMatch('/projects/*')
  const location = useLocation()
  const navigate = useNavigate()
  const home = location.pathname === '/'

  const directories = useAppStore((s) => s.groups)
  const pathKey = (path: string) => path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase()
  const groups = [
    ...projects.map((project) => ({
      key: 'project:' + project.id,
      title: String(project.title ?? '未命名项目'),
      Icon: Orbit,
    })),
    ...directories.map((dir) => ({
      key: pathKey(dir.path),
      title: dir.name,
      Icon: FolderOpen,
    })),
  ]
  const groupKey = ({ project, cwd }: Conversation['environment']) =>
    project ? 'project:' + project.projectId : pathKey(cwd)
  const grouped = new Map<string, typeof conversations>()
  for (const chat of conversations) {
    const key = groupKey(chat.environment)
    const rows = grouped.get(key)
    if (!key) continue
    if (rows) rows.push(chat)
    else grouped.set(key, [chat])
  }

  const [target, setTarget] = useState('')
  const menu = useRef<HTMLDivElement>(null)
  const chatTarget = chats.find((chat) => chat.id === target)
  async function manage(action: 'pin' | 'unpin' | 'rename' | 'delete') {
    menu.current?.hidePopover()
    if (!chatTarget) return
    const { id, title } = chatTarget
    let name: string | null = null
    if (action === 'rename') {
      name = await requestText({ title: '重命名对话', value: title })
      if (!name || name === title) return
    }
    if (action === 'delete' && !(await ask({
      title: '删除对话',
      message: `确定删除“${title}”吗？删除后无法恢复。工作目录中的文件会保留。`,
      action: '删除',
      danger: true,
    }))) return
    try {
      const snapshot = await window.api.manageConversation(id, action, name ?? undefined)
      useAppStore.getState().hydrate(snapshot)
      if (action === 'delete') {
        const drafts = { ...useAppStore.getState().drafts }
        delete drafts[id]
        useAppStore.setState({ drafts })
      }
    } catch (error) {
      notify(String(error))
    }
  }

  const recent = conversations.slice(0, all ? undefined : 5)
  const previewChat = preview && conversations.find(c => c.id === preview.id)
  const groupSelected = location.state?.groupChat === activeId || !recent.some(c => c.id === activeId)
  const renderChat = (chat: Conversation, inGroup: boolean) => {
    const title = historyTitle(chat)
    const current = home && chat.id === activeId
    const showPreview = () => {
      if (menu.current?.offsetWidth) return
      window.clearTimeout(previewTimer.current)
      previewTimer.current = window.setTimeout(() => setPreview({ id: chat.id, inGroup }), 280)
    }
    return (
      <button
        aria-describedby={preview?.id === chat.id && preview.inGroup === inGroup ? 'history-preview' : undefined}
        onMouseEnter={showPreview}
        onMouseLeave={hidePreview}
        onFocus={event => { if (event.currentTarget.matches(':focus-visible')) showPreview() }}
        onBlur={hidePreview}
        onPointerDown={hidePreview}
        onKeyDown={(event) => {
          if (!menu.current?.matches(':popover-open')) return
          if (event.ctrlKey || event.altKey || event.metaKey) return
          if (event.key.toLowerCase() === 'p') void manage(chatTarget?.pinned ? 'unpin' : 'pin')
          if (event.key.toLowerCase() === 'r') void manage('rename')
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          hidePreview()
          const panel = menu.current!
          setTarget(chat.id)
          panel.showPopover()
          panel.style.left = Math.max(4, Math.min(event.clientX, innerWidth - panel.offsetWidth - 4)) + 'px'
          panel.style.top = Math.max(4, Math.min(event.clientY, innerHeight - panel.offsetHeight - 4)) + 'px'
          event.currentTarget.focus()
        }}
        key={chat.id}
        type="button"
        className={`recent-row ${current && inGroup === groupSelected ? 'selected' : ''}`}
        onClick={async () => {
          hidePreview()
          const snapshot = await window.api.selectConversation(chat.id)
          useAppStore.getState().hydrate(snapshot)
          navigate('/', { state: inGroup ? { groupChat: chat.id } : null })
        }}
      >
        <span className="recent-title">
          {chat.pinned ? '★ ' : ''}
          {title}
        </span>
        <HistoryStatus stage={runs?.[chat.id]} unread={!!chat.unreadRunId && chat.id !== viewedId} updatedAt={chat.updatedAt} />
      </button>
    )
  }

  return (
    <aside className="sidenav">
      <div
        ref={menu}
        popover="auto"
        className="chat-menu"
        aria-label="对话操作"
      >
        <button onClick={() => void manage(chatTarget?.pinned ? 'unpin' : 'pin')}>
          <Pin size={14} />{chatTarget?.pinned ? '取消置顶' : '置顶'}<small>P</small>
        </button>
        <button onClick={() => void manage('rename')}><Pencil size={14} />重命名<small>R</small></button>
        <hr />
        <button onClick={() => void manage('delete')}><Trash2 size={14} />删除</button>
      </div>
      <div className="sidenav-brand">
        <div>
          <div className="brand-title">企业 AI 空间</div>
          <div className="brand-sub">0.3.0</div>
        </div>
      </div>
      <button
        type="button"
        aria-label="新建对话" title="新建对话"
        className={
          'nav-row ' + (home && !chats.some((c) => c.id === activeId && hasUserMessage(c)) ? 'selected' : '')
        }
        onClick={async () => {
          await openNewConversation()
          navigate('/')
        }}
      >
        <MessageCirclePlus size={16} />
        新建对话
      </button>
      <Link
        to={focused ? '/projects/' + focused.id : '/projects'}
        title={focused ? '直接进入「' + focused.title + '」' : '全部项目'}
        className={inProjects ? 'nav-row active' : 'nav-row'}
        aria-current={inProjects ? 'page' : undefined}
      >
        <Layers size={16} />
        项目
        <ProjectAlert />
      </Link>
      <NavLink to="/tasks" title="我的任务" className="nav-row">
        <ClipboardList size={16} />
        我的任务
      </NavLink>
      <NavLink to="/library" title="资料库" className="nav-row">
        <BookOpen size={16} />
        资料库
      </NavLink>
      <NavLink to="/brainstorm" title="头脑风暴" className="nav-row">
        <Lightbulb size={16} />
        头脑风暴
      </NavLink>
      <div className="nav-section">{filter}</div>
      <div
        className="recent-list"
        onScroll={({ currentTarget }) => {
          hidePreview()
          currentTarget.classList.add('scrolling')
          window.clearTimeout(hideScrollbar.current)
          hideScrollbar.current = window.setTimeout(() => currentTarget.classList.remove('scrolling'), 550)
        }}
      >
        <div className="recent-items">
          {recent.map(chat => renderChat(chat, false))}
          {!conversations.length && <p className="nav-empty">{archive ? '暂无归档对话' : '暂无对话'}</p>}
          {conversations.length > 5 && (
            <button className="more-row" onClick={() => expand(!all)}>
              {all ? '收起' : '查看更多 (' + (conversations.length - 5) + ')'}
            </button>
          )}
          {grouped.size > 0 && <div className="nav-section branch-label">分组</div>}
          {groups.map(({ key, title, Icon }) => {
            const rows = grouped.get(key)
            if (!rows) return null
            return (
              <details key={key} className="branch-group" open>
                <summary title={title}>
                  <ChevronRight size={14} />
                  <Icon size={15} />
                  <span>{title}</span>
                </summary>
                {rows.map(chat => renderChat(chat, true))}
              </details>
            )
          })}
        </div>
      </div>
      {previewChat && <HistoryPreview chat={previewChat} group={groups.find(g => g.key === groupKey(previewChat.environment))?.title} />}
      <div className="sidenav-bottom">
        <img
          className="avatar"
          src={account?.avatarUrl?.trim() || defaultAvatar}
          alt="账号头像"
          onError={({ currentTarget }) => {
            if (currentTarget.getAttribute('src') !== defaultAvatar) currentTarget.src = defaultAvatar
          }}
        />
        <div className="user-profile">
          <div className="user-name" title={name}>{name}</div>
          <div className="user-position" title={position}>{position}</div>
        </div>
        <button
          type="button"
          className="chrome-btn"
          title="设置"
          onClick={() => setSettingsOpen(true)}
        >
          <WorkspaceIcon name="settingsCog" size={16} />
        </button>
      </div>
    </aside>
  )
}
