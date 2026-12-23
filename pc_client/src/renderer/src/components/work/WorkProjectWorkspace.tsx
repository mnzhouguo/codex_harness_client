import { ProjectAssets } from './ProjectAssets'
import type { Asset } from './AssetDocument'
import {
  ArrowLeft,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleDot,
  Folder,
  ListChecks,
  MessageSquarePlus,
  MessagesSquare,
  PanelRight,
  Plug,
  AlignLeft,
  Users,
  Bot,
  Columns3,
  X,
} from 'lucide-react'
import { TeamProject, type Project } from './TeamProject'
import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'
import { projectDate, ProjectFolder } from './ProjectDetails'
import { Phase } from './Phase'

const tabs = [
  ['动态', MessagesSquare],
  ['计划', Columns3],
  ['任务', ListChecks],
  ['资产', Folder],
] as const

const stages = [
  ['todo', '待开始', CircleDashed],
  ['doing', '进行中', CircleDot],
  ['paused', '已暂停', CirclePause],
  ['done', '已完成', CircleCheck],
] as const

type LocalProject = {
  title: string
  goal: string
  owner: string
  members: string[]
  connectors: string[]
  experts: { id: string; name: string }[]
  feed: { id: string; name: string; text: string; at: number }[]
  planItems: {
    id: string
    title: string
    status: string
    description?: string
    dueAt?: string
    priority?: string
  }[]
  tasks: { id: string; title: string; status: string; assignee: string; due?: string }[]
  assets: Asset[]
}

export function WorkProjectWorkspace() {
  const { id } = useParams()
  const navigate = useNavigate()
  const work = useAppStore((s) => s.work)
  const project = work.projects?.find((p) => String(p.id) === id)
  const [params] = useSearchParams()
  const taskId = params.get('task')
  const [tab, setTab] = useState(taskId ? 2 : 0)
  const [config, setConfig] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    setTab(taskId ? 2 : 0)
    setConfig(null)
    setError('')
  }, [id, taskId])
  const startChat = async (taskId?: string) => {
    if (!id || !project) return
    try {
      const snapshot = await window.api.createConversation(id, taskId)
      useAppStore.getState().hydrate(snapshot as never)
      navigate('/')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  if (!project)
    return (
      <div className="work-page project-empty">
        <Folder size={28} />
        <h1>暂时无法查看项目</h1>
        <p>{work.error || '请确认已登录正确的员工账号，且仍是项目成员。'}</p>
        <button className="project-btn" onClick={() => navigate('/projects')}>
          返回项目列表
        </button>
      </div>
    )
  if (project.phase)
    return <TeamProject key={id} project={project as Project} startChat={startChat} chatError={error} />
  const {
    title,
    goal,
    owner,
    feed = [],
    planItems: plans = [],
    tasks = [],
    assets = [],
    members = [],
    connectors = [],
    experts = [],
  } = project as LocalProject
  const counts = [feed.length, plans.length, tasks.length, assets.length]
  const showConfig = config ?? tab === 0
  const board = stages.map(([status, label, Icon]) => ({
    status,
    label,
    Icon,
    items: plans.filter((item) => item.status === status),
  }))
  const done = board[3].items.length
  const empty = [
    ['还没有项目动态', '成员发布的消息会显示在这里。'],
    ['暂无计划', ''],
    ['还没有执行任务', '派发任务后，可在这里跟踪执行和验收进度。'],
  ][tab]
  const EmptyIcon = tabs[tab][1]
  return (
    <main className="work-page project-workspace">
      <header className="projects-header">
        <button
          className="project-btn icon-only back"
          title="返回全部项目"
          aria-label="返回全部项目"
          onClick={() => navigate('/projects')}
        >
          <ArrowLeft size={18} />
        </button>
        <ProjectFolder />
        <h1 title={title}>{title || '未命名项目'}</h1>
        <span className="project-role">{owner && owner === work.me ? '我创建' : '我参与'}</span>
        <span className="project-members">
          <Users size={15} />
          {members.length} 位成员
        </span>
        <button className="project-btn primary" onClick={() => void startChat()}>
          <MessageSquarePlus size={16} />
          发起项目对话
        </button>
      </header>
      <nav className="project-tabs" aria-label="项目视图">
        {tabs.map(([label, Icon], i) => (
          <button key={label} aria-current={tab === i ? 'page' : undefined} onClick={() => setTab(i)}>
            <Icon size={16} />
            {label}
            {counts[i] > 0 && <b>{counts[i]}</b>}
          </button>
        ))}
        <button className="config-toggle" aria-pressed={showConfig} onClick={() => setConfig(!showConfig)}>
          <PanelRight size={16} />
          项目配置
        </button>
      </nav>
      {error && (
        <div role="alert" className="project-error">
          {error}
        </div>
      )}
      <div className="project-body">
        <section
          key={tab}
          className={tab === 3 ? 'project-pane asset-pane' : 'project-pane'}
          aria-label={tabs[tab][0]}
        >
          {tab === 0 && (
            <>
              {plans.length > 0 && (
                <section className="plan-summary">
                  <header>
                    <h2>计划进度</h2>
                    <span>
                      已完成 {done} / {plans.length}
                    </span>
                    <button onClick={() => setTab(1)}>
                      查看计划
                      <ChevronRight size={14} />
                    </button>
                  </header>
                  <div className="plan-track" aria-hidden="true">
                    {board.map(({ status, items }) => (
                      <i key={status} data-stage={status} style={{ flex: items.length }} />
                    ))}
                  </div>
                  <div className="plan-legend">
                    {board.map(({ status, label, items }) => (
                      <span key={status}>
                        <i data-stage={status} />
                        {label} <strong>{items.length}</strong>
                      </span>
                    ))}
                  </div>
                </section>
              )}
              <h2>项目动态</h2>
              {feed.map((item) => (
                <article className="project-update" key={item.id}>
                  <span>{(item.name || '成员').slice(0, 1)}</span>
                  <div>
                    <strong>{item.name || '成员'}</strong>
                    <time>{projectDate(item.at)}</time>
                    <p>{item.text}</p>
                  </div>
                </article>
              ))}
            </>
          )}
          {tab === 1 && (
            <div className="project-board">
              {board.map(({ status, label, Icon, items }) => (
                <section className="plan-lane" data-stage={status} key={status}>
                  <h2>
                    <Icon size={16} />
                    {label}
                    <span>{items.length}</span>
                  </h2>
                  {items.length === 0 && <p>暂无事项</p>}
                  {items.map((item) => (
                    <article key={item.id}>
                      <strong>{item.title}</strong>
                      {item.description && <p>{item.description}</p>}
                      {(item.priority || item.dueAt) && (
                        <small>{[item.priority, item.dueAt].filter(Boolean).join(' · ')}</small>
                      )}
                    </article>
                  ))}
                </section>
              ))}
            </div>
          )}
          {tab === 2 && tasks.length > 0 && (
            <>
              <div className="project-line project-task directory-columns">
                <span>任务名称</span>
                <span>状态</span>
                <span>截止时间</span>
                <span>操作</span>
              </div>
              {tasks.map((task) => (
                <article
                  key={task.id}
                  className="project-line project-task"
                  aria-current={task.id === taskId ? 'true' : undefined}
                >
                  <strong>
                    {task.status === 'done' ? <CheckCheck size={17} /> : <ListChecks size={17} />}
                    {task.title}
                  </strong>
                  <Phase value={task.status === 'pending' ? '待处理' : task.status} />
                  <time>{projectDate(task.due) || '—'}</time>
                  {task.assignee === work.me && (
                    <button className="project-btn" onClick={() => void startChat(task.id)}>
                      发起任务对话
                    </button>
                  )}
                </article>
              ))}
            </>
          )}
          {tab === 3 && (
            <ProjectAssets
              key={id}
              assets={assets}
              project={id!}
              title={title}
              owner={!!owner && owner === work.me}
            />
          )}
          {tab !== 1 && tab !== 3 && counts[tab] === 0 && (
            <div className="project-empty">
              <span>
                <EmptyIcon size={25} />
              </span>
              <strong>{empty[0]}</strong>
              <p>{empty[1]}</p>
            </div>
          )}
        </section>
        {showConfig && (
          <aside className="project-config">
            <header>
              <h2>项目配置</h2>
              <button className="project-btn icon-only" title="收起配置" onClick={() => setConfig(false)}>
                <X size={16} />
              </button>
            </header>
            <section>
              <h3>
                <AlignLeft size={16} />
                项目指令
              </h3>
              <p>{goal?.trim() || '未填写项目指令'}</p>
            </section>
            <section>
              <h3>
                <Plug size={16} />
                连接器 <b>{connectors.length}</b>
              </h3>
              {connectors.length ? (
                <ul>
                  {connectors.map((key) => (
                    <li key={key} title={key}>
                      {work.catalog?.connectors?.[key]?.name || '未命名连接器'}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>未绑定连接器</p>
              )}
            </section>
            <section>
              <h3>
                <Bot size={16} />
                专家 <b>{experts.length}</b>
              </h3>
              {experts.length ? (
                <ul>
                  {experts.map((item) => (
                    <li key={item.id}>{item.name || '未命名专家'}</li>
                  ))}
                </ul>
              ) : (
                <p>未绑定专家</p>
              )}
            </section>
          </aside>
        )}
      </div>
    </main>
  )
}
