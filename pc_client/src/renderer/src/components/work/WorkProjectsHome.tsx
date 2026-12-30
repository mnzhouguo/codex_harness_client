import type { Project } from '@shared/models/project'
import { ChevronRight, FolderClosed, LayoutGrid, List, LogOut, Plus, RefreshCw, Search, Star, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'
import { NewProjectDialog } from './NewProjectDialog'
import { Phase } from './Phase'
import { ProjectAlert } from './ProjectAlert'
import { projectDate, ProjectFolder, projectPlans } from './ProjectDetails'
import { useProjectPreferences } from './projectPreferences'

function PlanProgress({ items }: { items: ReturnType<typeof projectPlans> }) {
  if (!items.length) return <span>—</span>
  const completed = items.filter((item) => item.stage === 'done').length
  return (
    <span className="project-progress" title={`已完成 ${completed} 项，共 ${items.length} 项`}>
      <span>
        <i style={{ width: (completed / items.length) * 100 + '%' }} />
      </span>
      {completed} / {items.length}
    </span>
  )
}

function ProjectEntry({ project, cards, focused }: { project: Project; cards: boolean; focused: boolean }) {
  const navigate = useNavigate()
  const { id, title, goal, phase, members, tasks, events, updatedAt, created } = project
  const updated = projectDate(updatedAt ?? events?.[0]?.created ?? created) || '—'
  const progress = <PlanProgress items={projectPlans(project)} />
  const people = Array.isArray(members) ? members.length : 0
  const count = Array.isArray(tasks) ? tasks.length : 0
  return (
    <button
      className={cards ? 'project-card' : 'directory-row project-entry'}
      onClick={() => navigate('/projects/' + id)}
    >
      <span className="project-name">
        <ProjectFolder />
        <span>
          <strong title={title}>{title || '未命名项目'}</strong>
          {!cards && goal && <small>{goal}</small>}
        </span>
        {focused && <Star className="project-star" size={15} aria-label="已关注" />}
        <ProjectAlert project={id} />
        {phase && <Phase value={phase} />}
      </span>
      {cards ? (
        <>
          <span className="card-goal" title={goal}>{goal || '未填写项目目标'}</span>
          <span className="card-progress">目标计划进度{progress}</span>
          <span className="card-meta">
            <span>成员 {people}</span>
            <span>任务 {count}</span>
            <span title="最近更新">{updated}</span>
          </span>
        </>
      ) : (
        <>
          {progress}
          <span>{people} 人</span>
          <span>{count} 项</span>
          <span>{updated}</span>
          <ChevronRight size={16} />
        </>
      )}
    </button>
  )
}

export function WorkProjectsHome() {
  const work = useAppStore((s) => s.work)
  const [query, setQuery] = useState('')
  const [issue, setIssue] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [creating, setCreating] = useState(false)
  const { view, focusedId, update } = useProjectPreferences()
  const cards = view === 'cards'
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

  const projects = (work.projects ?? []).filter((p) =>
    String(p.title ?? '')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  return (
    <main className="work-page projects-home">
      <header className="projects-header">
        <h1>我的项目</h1>
        <span className="workspace-name" data-offline={Boolean(error)}>
          {account?.workspaceName && account.workspaceName + ' · '}
          {account?.name}
          {error && ' · 离线'}
        </span>
        <button
          className="project-btn"
          onClick={() => void window.api.workRequest({ op: 'logout' }).catch((e) => setIssue(String(e)))}
        >
          <LogOut size={15} />
          退出账号
        </button>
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
          <div className="task-scopes plan-switch" role="group" aria-label="项目展示方式">
            <button aria-pressed={!cards} title="列表视图" onClick={() => update({ view: 'list' })}>
              <List size={16} />列表
            </button>
            <button aria-pressed={cards} title="卡片视图" onClick={() => update({ view: 'cards' })}>
              <LayoutGrid size={15} />卡片
            </button>
          </div>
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
          {!cards && (
            <div className="directory-row directory-columns">
              <span>
                项目名称 <b>{projects.length}</b>
              </span>
              <span>目标计划进度</span>
              <span>成员</span>
              <span>任务</span>
              <span>最近更新</span>
            </div>
          )}
          {projects.length === 0 ? (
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
                      : account?.canCreate
                        ? '点击「新建项目」填写项目名称和目标。'
                        : '请联系项目负责人加入项目。')}
                </p>
              )}
            </div>
          ) : (
            <div className={cards ? 'project-cards' : undefined}>
              {projects.map(p => (
                <ProjectEntry key={p.id} project={p} cards={cards} focused={p.id === focusedId} />
              ))}
            </div>
          )}
        </section>
      </div>
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
    </main>
  )
}
