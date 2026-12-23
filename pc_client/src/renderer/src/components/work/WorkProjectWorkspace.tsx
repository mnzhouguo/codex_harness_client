import { ProjectAssets } from './ProjectAssets'
import { ask } from '../AppDialog'
import {
  FolderClosed,
  RefreshCw,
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
  X,
} from 'lucide-react'
import { ProjectTasks, verdict } from './ProjectTasks'
import { Activity, useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'
import { projectDate, projectPlans, type Project } from './ProjectDetails'

const tabs = ['动态', '计划', '任务', '资产']

const stages = [
  ['todo', '待开始', CircleDashed],
  ['doing', '进行中', CircleDot],
  ['paused', '已暂停', CirclePause],
  ['done', '已完成', CircleCheck],
] as const

const events: Record<string, string> = {
  capabilities: '更新能力授权',
  archive: '归档项目',
  restore: '恢复项目',
  configure: '配置项目',
  settings: '更新项目设置',
  member_add: '添加成员',
  member_remove: '移除成员',
  create: '创建项目',
  authorize: '授权开工',
  claim: '开始执行',
  finish: '执行结束',
  upload: '确认共享',
  verify: '提交真机记录',
  accept: '验收通过',
  return: '退回整改',
}
export function WorkProjectWorkspace() {
  const { id } = useParams()
  const navigate = useNavigate()
  const work = useAppStore((s) => s.work)
  const project = work.projects?.find((p) => p.id === id) as Project | undefined
  const [params] = useSearchParams()
  const taskId = params.get('task')
  const [tab, setTab] = useState(taskId ? 2 : 0)
  const [config, setConfig] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.api.workList()
  }, [id])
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
  const { title, goal, owner, events: feed, tasks, assets = [], members, connectors, experts } = project
  const plans = projectPlans(project)
  const manage = project.phase !== 'archived' && (project.canManage ?? owner === work.me)
  const canChat = !!project.capabilityVersion && !['archived', 'draft'].includes(project.phase)
  const person = (id: string) => {
    const member = work.people?.find((p) => p.id === id)
    return member?.fullName || member?.name || '未识别成员'
  }
  const agent = (id: string) => work.agents?.find((a) => a.id === id)?.role || '当前不可用'
  const toggleCapability = async () => {
    if (
      project.capabilityVersion &&
      !(await ask({
        title: '停用项目能力？',
        message: '停用后将暂停自动执行，项目对话不能发起新回合。',
        action: '确认停用',
        danger: true,
      }))
    )
      return
    setBusy(true)
    setError('')
    try {
      await window.api.workRequest({
        op: 'capabilities',
        project: project.id,
        rev: project.rev,
        enabled: !project.capabilityVersion,
      })
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  const counts = [feed.length, plans.length, tasks.length, assets.length]
  const showConfig = config ?? tab === 0
  const columns = project.plans?.length
    ? [stages[0], stages[1], ['review', '待验收', CircleDashed] as const, stages[3]]
    : stages
  const board = columns.map(([status, label, Icon]) => ({
    status,
    label,
    Icon,
    items: plans.filter((item) => item.stage === status),
  }))
  const done = board[3].items.length
  const empty = [
    ['还没有项目动态', '项目变更和执行记录会显示在这里。'],
    ['暂无计划', ''],
    ['还没有执行任务', '派发任务后，可在这里跟踪执行和验收进度。'],
  ][tab]
  const EmptyIcon = tab === 0 ? MessagesSquare : ListChecks
  return (
    <main className="work-page project-workspace project-detail">
      <header className="projects-header">
        <button
          className="project-back"
          title="返回全部项目"
          aria-label="返回全部项目"
          onClick={() => navigate('/projects')}
        >
          <FolderClosed size={15} />
          项目
        </button>
        <span aria-hidden="true">/</span>
        <h1 title={title}>{title || '未命名项目'}</h1>
        <span className="project-members">
          <span className="project-role">{owner && owner === work.me ? '我创建' : '我参与'}</span>
          <Users size={15} />
          {members.length} 位成员
        </span>
        <button className="project-btn icon-only" title="刷新项目" onClick={() => void window.api.workList()}>
          <RefreshCw size={15} />
        </button>
        <button className="project-btn primary" disabled={!canChat} onClick={() => void startChat()}>
          <MessageSquarePlus size={16} />
          发起项目对话
        </button>
      </header>
      <nav className="project-tabs" aria-label="项目视图">
        {tabs.map((label, i) => (
          <button key={label} aria-current={tab === i ? 'page' : undefined} onClick={() => setTab(i)}>
            <span>{label}</span>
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
          key={id}
          className={tab === 3 ? 'project-pane asset-pane' : 'project-pane'}
          aria-label={tabs[tab]}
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
                <article className="project-update" key={item.rev}>
                  <span>{person(item.actor).slice(0, 1)}</span>
                  <div>
                    <strong>{person(item.actor)}</strong>
                    <time>{projectDate(item.created)}</time>
                    <p>
                      {events[item.op] || '更新项目'}
                      {item.op === 'capabilities' && (item.detail.enabled ? ' · 启用 v1' : ' · 停用 v1')}
                    </p>
                    {item.detail.results?.map((r, i) => (
                      <p key={i}>
                        {project.criteria[i]} · {verdict[r]} {item.detail.assessment?.[i]?.reason}
                      </p>
                    ))}
                    {item.detail.digest && <p>版本 {item.detail.digest.slice(0, 12)}</p>}
                    {(item.detail.report || item.detail.reason) && (
                      <p>
                        {[item.detail.device, item.detail.system, item.detail.report || item.detail.reason]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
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
                      {(item.assignee || item.due) && (
                        <small>
                          {[item.assignee && person(item.assignee), item.due].filter(Boolean).join(' · ')}
                        </small>
                      )}
                    </article>
                  ))}
                </section>
              ))}
            </div>
          )}
          {tasks.length > 0 && (
            <Activity mode={tab === 2 ? 'visible' : 'hidden'}>
              <ProjectTasks project={project} startChat={startChat} person={person} />
            </Activity>
          )}
          {tab === 3 && (
            <ProjectAssets
              key={id}
              assets={assets}
              project={project.id}
              title={title}
              owner={manage}
              status={project.assetStatus}
              conflict={project.assetConflict}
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
                <Users size={16} />
                项目成员
              </h3>
              <dl className="project-people">
                <dt>负责人</dt>
                <dd>{person(owner)}</dd>
                {project.developer && (
                  <>
                    <dt>开发</dt>
                    <dd>{person(project.developer)}</dd>
                  </>
                )}
                {project.tester && (
                  <>
                    <dt>测试</dt>
                    <dd>{person(project.tester)}</dd>
                  </>
                )}
                {members
                  .filter((id) => ![owner, project.developer, project.tester].includes(id))
                  .map((id) => (
                    <div key={id}>
                      <dt>成员</dt>
                      <dd>{person(id)}</dd>
                    </div>
                  ))}
              </dl>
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
                    <li key={item.id}>{agent(item.id)}</li>
                  ))}
                </ul>
              ) : (
                <p>未绑定专家</p>
              )}
            </section>
            {project.agent && (
              <section>
                <h3>适配能力 {project.capabilityVersion ? 'v1' : '已停用'}</h3>
                <p>Agent · {agent(project.agent)}</p>
                <p>{feed.find((e) => e.detail.match)?.detail.match}</p>
                <p>开发 · 布局适配、工程查询与构建</p>
                <p>测试与验收 · 真机核验</p>
                {manage && project.phase !== 'done' && (
                  <button className="project-btn" disabled={busy} onClick={toggleCapability}>
                    {project.capabilityVersion ? '停用项目能力' : '重新启用 v1'}
                  </button>
                )}
              </section>
            )}
          </aside>
        )}
      </div>
    </main>
  )
}
