import {
  ChevronRight,
  FolderOpen,
  MessageCirclePlus,
  Layers,
  ClipboardList,
  BookOpen,
  Lightbulb,
} from 'lucide-react'
import { useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { MaterialIcon } from '../ui/MaterialIcon'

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

export function AppSideNav({ filter }: { filter: string }) {
  const [all, expand] = useState(false)
  const archive = filter === '已归档'
  const runs = useAppStore((s) => s.runStates)
  const account = useAppStore((s) => s.work.account)
  const chats = useAppStore((s) => s.conversations)
  const conversations = chats
    .filter(
      (c) =>
        !!c.archived === archive &&
        (filter !== '执行中' || runs?.[c.id]) &&
        (filter !== '已置顶' || c.pinned),
    )
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
  const activeId = useAppStore((s) => s.activeId)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const projects = useAppStore((s) => s.work.projects) ?? []
  const location = useLocation()
  const navigate = useNavigate()
  const libraryMode = useAppStore((s) => s.libraryMode)
  const setLibraryMode = useAppStore((s) => s.setLibraryMode)
  const home = location.pathname === '/' && !libraryMode

  return (
    <aside className="sidenav">
      <div className="sidenav-brand">
        <div>
          <div className="brand-title">鸿蒙 AI 大脑</div>
          <div className="brand-sub">0.3.0</div>
        </div>
      </div>
      <button
        type="button"
        aria-label="新建对话"
        className={
          'nav-row ' + (home && !chats.find((c) => c.id === activeId)?.messages.length ? 'selected' : '')
        }
        onClick={async () => {
          setLibraryMode(false)
          const snap = await window.api.createConversation()
          useAppStore.getState().hydrate(snap as never)
          navigate('/')
        }}
      >
        <MessageCirclePlus size={16} />
        新建对话
      </button>
      <NavLink onClick={() => setLibraryMode(false)} to="/projects" className="nav-row">
        <Layers size={16} />
        项目
      </NavLink>
      <NavLink onClick={() => setLibraryMode(false)} to="/tasks" className="nav-row">
        <ClipboardList size={16} />
        我的任务
      </NavLink>
      <button
        className={'nav-row ' + (libraryMode && location.pathname === '/' ? 'selected' : '')}
        onClick={() => {
          setLibraryMode(true)
          useAppStore.getState().setDeliveryTab('交付成果')
          useAppStore.getState().setDeliveryVisible(true)
          navigate('/')
        }}
      >
        <BookOpen size={16} />
        资料库
      </button>
      <NavLink onClick={() => setLibraryMode(false)} to="/brainstorm" className="nav-row">
        <Lightbulb size={16} />
        头脑风暴
      </NavLink>
      <div className="nav-section">{filter}</div>
      <div className="recent-list">
        {conversations.slice(0, all ? undefined : 5).map((chat) => (
          <button
            key={chat.id}
            type="button"
            className={`recent-row ${home && chat.messages.length > 0 && chat.id === activeId ? 'selected' : ''}`}
            onClick={() => {
              setLibraryMode(false)
              navigate('/')
              void window.api
                .selectConversation(chat.id)
                .then((s) => useAppStore.getState().hydrate(s as never))
            }}
          >
            <span
              className="recent-title"
              title={[chat.environment.project?.projectTitle, chat.environment.project?.taskTitle, chat.title]
                .filter(Boolean)
                .join(' / ')}
            >
              {chat.pinned ? '★ ' : ''}
              {chat.title}
            </span>
            <span className="recent-time">{runs?.[chat.id] ?? relativeTime(chat.updatedAt)}</span>
          </button>
        ))}
        {!conversations.length && <p className="nav-empty">{archive ? '暂无归档对话' : '暂无对话'}</p>}
        {conversations.length > 5 && (
          <button className="more-row" onClick={() => expand(!all)}>
            {all ? '收起' : '查看更多 (' + (conversations.length - 5) + ')'}
          </button>
        )}
        {projects.length > 0 && <div className="nav-section branch-label">项目与任务</div>}
        {projects.map((project) => {
          const title = String(project.title ?? '未命名项目')
          const tasks = Array.isArray(project.tasks)
            ? (project.tasks as Array<Record<string, unknown>>).slice(0, 4)
            : []
          return (
            <details
              key={String(project.id)}
              className="branch-group"
              open={
                location.pathname === '/projects/' + project.id ||
                (home && chats.find((c) => c.id === activeId)?.environment.project?.projectId === project.id)
              }
            >
              <summary title={title}>
                <ChevronRight size={14} />
                <FolderOpen size={15} />
                <span>{title}</span>
              </summary>
              <button
                type="button"
                className="branch-title"
                onClick={() => {
                  setLibraryMode(false)
                  navigate(`/projects/${String(project.id)}`)
                }}
              >
                项目概览
              </button>
              {tasks.map((task) => (
                <button
                  key={String(task.id ?? task.title)}
                  type="button"
                  className="branch-child"
                  onClick={() => {
                    setLibraryMode(false)
                    navigate('/projects/' + project.id + '?task=' + encodeURIComponent(String(task.id)))
                  }}
                >
                  {String(task.title ?? '任务')}
                </button>
              ))}
            </details>
          )
        })}
      </div>
      <div className="sidenav-bottom">
        <div className="avatar">
          <MaterialIcon name="person" size={16} />
        </div>
        <div className="user-name">{account?.name || '本地工作区'}</div>
        <button
          type="button"
          className="chrome-btn"
          title="设置"
          onClick={() => setSettingsOpen(true, 'models')}
        >
          <WorkspaceIcon name="settingsCog" size={16} />
        </button>
      </div>
    </aside>
  )
}
