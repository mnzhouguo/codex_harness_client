import { AppDialog } from '../AppDialog'
import { ChevronRight, FolderClosed, LogOut, Plus, RefreshCw, Search, UserRound, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'
import { NewProjectDialog } from './NewProjectDialog'
import { Phase } from './Phase'
import { projectDate, ProjectFolder } from './ProjectDetails'

function PlanProgress({ items }: { items: unknown }) {
  if (!Array.isArray(items) || !items.length) return <span>—</span>
  const completed = items.filter((item) => item.status === 'done').length
  return (
    <span className="project-progress" title={`已完成 ${completed} 项，共 ${items.length} 项`}>
      <span>
        <i style={{ width: (completed / items.length) * 100 + '%' }} />
      </span>
      {completed} / {items.length}
    </span>
  )
}

export function WorkProjectsHome() {
  const work = useAppStore((s) => s.work)
  const [query, setQuery] = useState('')
  const [issue, setIssue] = useState('')
  const [loginIssue, setLoginIssue] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [login, setLogin] = useState(false)
  const navigate = useNavigate()
  const { account, error } = work

  async function refresh() {
    setRefreshing(true)
    setIssue('')
    try {
      await window.api.workList()
    } catch (err) {
      setIssue(String(err))
    } finally {
      setRefreshing(false)
    }
  }
  useEffect(() => {
    void refresh()
  }, [])

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setLoginIssue('')
    try {
      await window.api.workRequest({ op: 'login', ...data })
      setLogin(false)
    } catch (err) {
      setLoginIssue(String(err))
    } finally {
      setBusy(false)
    }
  }
  const projects = (work.projects ?? []).filter((p) =>
    String(p.title ?? '')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const count = (value: unknown) => (Array.isArray(value) ? value.length : 0)
  return (
    <main className="work-page projects-home">
      <header className="projects-header">
        <h1>我的项目</h1>
        <span className="workspace-name" data-offline={Boolean(error)}>
          {account?.name || '本地工作区'}
        </span>
        {account ? (
          <button
            className="project-btn"
            onClick={() => void window.api.workRequest({ op: 'logout' }).catch((e) => setIssue(String(e)))}
          >
            <LogOut size={15} />
            退出账号
          </button>
        ) : (
          <button
            className="project-btn"
            onClick={() => {
              setIssue('')
              setLoginIssue('')
              setLogin(true)
            }}
          >
            <UserRound size={15} />
            员工登录
          </button>
        )}
      </header>
      <div className="project-directory">
        <div className="directory-tools">
          <label className="project-search">
            <Search size={16} />
            <input
              aria-label="搜索项目"
              placeholder="搜索项目"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button aria-label="清除搜索" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            )}
          </label>
          <button
            className="project-btn icon-only"
            aria-label="刷新项目"
            title="刷新项目"
            disabled={refreshing}
            onClick={refresh}
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <button
            className="project-btn primary"
            disabled={!account?.canCreate}
            title={account?.canCreate ? '新建项目' : '需要有创建权限的员工账号'}
            onClick={() => setCreating(true)}
          >
            <Plus size={17} />
            新建项目
          </button>
        </div>
        {account && !account.canCreate && <p className="access-hint">如需创建项目，请联系管理员开通权限。</p>}
        {issue && <p role="alert">{issue}</p>}
        <section aria-label="全部项目" aria-busy={refreshing}>
          <div className="directory-row directory-columns">
            <span>
              项目名称 <b>{projects.length}</b>
            </span>
            <span>计划进度</span>
            <span>成员</span>
            <span>任务</span>
            <span>最近更新</span>
          </div>
          {error || projects.length === 0 ? (
            <div className="project-empty" role="status">
              <FolderClosed size={30} />
              <strong>
                {refreshing
                  ? '正在加载项目…'
                  : error
                    ? '暂时无法加载项目'
                    : query.trim()
                      ? '没有匹配的项目'
                      : '还没有项目'}
              </strong>
              {!refreshing && (
                <p>
                  {error ||
                    (query.trim()
                      ? '请尝试其他项目名称。'
                      : account
                        ? account.canCreate
                          ? '点击「新建项目」填写目标和验收标准。'
                          : '请联系项目负责人加入项目。'
                        : '员工登录后可查看团队项目和任务。')}
                </p>
              )}
            </div>
          ) : (
            projects.map((p) => (
              <button
                key={String(p.id)}
                className="directory-row project-entry"
                onClick={() => navigate('/projects/' + p.id)}
              >
                <span className="project-name">
                  <ProjectFolder />
                  <span>
                    <strong>{String(p.title || '未命名项目')}</strong>
                    {Boolean(p.goal) && <small>{String(p.goal)}</small>}
                  </span>
                  {Boolean(p.phase) && <Phase value={String(p.phase)} />}
                </span>
                <PlanProgress items={p.phase ? p.tasks : p.planItems} />
                <span>{count(p.members)} 人</span>
                <span>{count(p.tasks)} 项</span>
                <span>
                  {projectDate(
                    p.updatedAt ?? ((Array.isArray(p.events) && p.events[0]?.created) || p.createdAt),
                  ) || '—'}
                </span>
                <ChevronRight size={16} />
              </button>
            ))
          )}
        </section>
      </div>
      {login && (
        <AppDialog title="员工登录" busy={busy} onClose={() => setLogin(false)}>
          <form className="ui-form" onSubmit={signIn} aria-busy={busy}>
            <label>
              用户名
              <input name="name" autoComplete="username" placeholder="请输入用户名" autoFocus required />
            </label>
            <label>
              密码
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="请输入密码"
                required
              />
            </label>
            {loginIssue && <p role="alert">{loginIssue}</p>}
            <button className="ink-btn" disabled={busy}>
              {busy ? '登录中…' : '登录'}
            </button>
          </form>
        </AppDialog>
      )}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
    </main>
  )
}
