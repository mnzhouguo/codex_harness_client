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
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  if (day < 7) return `${day} 天前`
  return `${local.getMonth() + 1}月${local.getDate()}日`
}

function WorkspaceLogo() {
  return (
    <svg className="logo" viewBox="0 0 34 34" width="22" height="22" aria-hidden>
      <path
        d="M17 7c-4-3-9 0-9 4-4 2-3 7 0 9-1 5 3 9 9 7 6 2 10-2 9-7 3-2 4-7 0-9 0-4-5-7-9-4Z"
        fill="none"
        stroke="#344054"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <path d="M17 8v18" fill="none" stroke="#168b85" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M10 16h4l3-3" fill="none" stroke="#168b85" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M24 16h-4l-3-3" fill="none" stroke="#168b85" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M11 22l3-2" fill="none" stroke="#168b85" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M23 22l-3-2" fill="none" stroke="#168b85" strokeWidth="1.9" strokeLinecap="round" />
      {[
        [10, 16],
        [24, 16],
        [14, 20],
        [20, 20],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" fill="#168b85" />
      ))}
    </svg>
  )
}

export function AppSideNav() {
  const conversations = useAppStore((s) => s.conversations)
  const activeId = useAppStore((s) => s.activeId)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const libraryMode = useAppStore((s) => s.libraryMode)
  const setLibraryMode = useAppStore((s) => s.setLibraryMode)
  const setDeliveryVisible = useAppStore((s) => s.setDeliveryVisible)
  const projects = useAppStore((s) => s.work.projects) ?? []
  const location = useLocation()
  const navigate = useNavigate()
  const home = location.pathname === '/'

  return (
    <aside className="sidenav">
      <div className="sidenav-brand">
        <WorkspaceLogo />
        <div>
          <div className="brand-title">鸿蒙 AI 大脑</div>
          <div className="brand-sub">工作台</div>
        </div>
      </div>
      <button
        type="button"
        className="nav-row"
        onClick={() => {
          setLibraryMode(false)
          navigate('/')
          void window.api.createConversation().then((s) => useAppStore.getState().hydrate(s as never))
        }}
      >
        <MaterialIcon name="addCircleOutline" size={18} /> 新建任务
      </button>
      <NavLink to="/projects" className="nav-row" onClick={() => setLibraryMode(false)}>
        <MaterialIcon name="folderOutlined" size={18} /> 项目
      </NavLink>
      <NavLink to="/tasks" className="nav-row" onClick={() => setLibraryMode(false)}>
        <MaterialIcon name="taskAltOutlined" size={18} /> 任务
      </NavLink>
      <button
        type="button"
        className={`nav-row ${home && libraryMode ? 'selected' : ''}`}
        onClick={() => {
          setLibraryMode(true)
          setDeliveryVisible(true)
          navigate('/')
        }}
      >
        <WorkspaceIcon name="bookOpen" size={18} /> 资料库
      </button>
      <NavLink to="/brainstorm" className="nav-row" onClick={() => setLibraryMode(false)}>
        <MaterialIcon name="lightbulbOutline" size={18} /> 头脑风暴
      </NavLink>
      <div className="nav-section">最近</div>
      <div className="recent-list">
        {conversations.slice(0, 8).map((chat) => (
          <button
            key={chat.id}
            type="button"
            className={`recent-row ${home && !libraryMode && chat.id === activeId ? 'selected' : ''}`}
            onClick={() => {
              setLibraryMode(false)
              navigate('/')
              void window.api.selectConversation(chat.id).then((s) => useAppStore.getState().hydrate(s as never))
            }}
          >
            <span className="recent-title">{chat.title}</span>
            <span className="recent-time">{relativeTime(chat.updatedAt)}</span>
          </button>
        ))}
        {conversations.length > 8 && <div className="more-row">查看更多 ({conversations.length - 8})</div>}
        <div className="nav-section branch-label">分支</div>
        {projects.map((project) => {
          const title = String(project.title ?? '未命名项目')
          const tasks = Array.isArray(project.tasks) ? (project.tasks as Array<Record<string, unknown>>).slice(0, 4) : []
          return (
            <div key={title} className="branch-group">
              <button
                type="button"
                className="branch-title"
                onClick={() => {
                  setLibraryMode(false)
                  navigate('/projects')
                }}
              >
                {title}
              </button>
              {tasks.map((task) => (
                <button
                  key={String(task.id ?? task.title)}
                  type="button"
                  className="branch-child"
                  onClick={() => {
                    setLibraryMode(false)
                    navigate('/tasks')
                  }}
                >
                  {String(task.title ?? '任务')}
                </button>
              ))}
            </div>
          )
        })}
      </div>
      <div className="sidenav-bottom">
        <div className="avatar">
          <MaterialIcon name="person" size={16} />
        </div>
        <div className="user-name">滴水</div>
        <button type="button" className="chrome-btn" title="设置" onClick={() => setSettingsOpen(true, 'models')}>
          <WorkspaceIcon name="settingsCog" size={16} />
        </button>
      </div>
    </aside>
  )
}
