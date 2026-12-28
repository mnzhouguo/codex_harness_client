import { ProjectAssets } from './ProjectAssets'
import { LocalWorkspaceDialog } from './LocalWorkspaceDialog'
import {
  FolderClosed,
  RefreshCw,
  Settings2,
  Folder,
  MessageSquarePlus,
  PanelRight,
  Plug,
  Hammer,
  AlignLeft,
  ListChecks,
  Users,
  Bot,
  X,
} from 'lucide-react'
import { canManageProject } from '@shared/models/project'
import { groupPlans, ProjectPlans } from './ProjectPlans'
import { ProjectTasks } from './ProjectTasks'
import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'
import { projectPlans } from './ProjectDetails'
import { ProjectActivity } from './ProjectActivity'

const tabs = ['动态', '计划', '任务', '资产']

export function WorkProjectWorkspace() {
  const { id } = useParams()
  const navigate = useNavigate()
  const work = useAppStore((s) => s.work)
  const project = work.projects?.find((p) => p.id === id)
  const [params] = useSearchParams()
  const taskId = params.get('task')
  const [tab, setTab] = useState(taskId ? 2 : 0)
  const [taskPlan, setTaskPlan] = useState('')
  const [focusId, setFocusId] = useState(taskId)
  const [showConfig, setConfig] = useState(false)
  const [localOpen, setLocalOpen] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.api.workList()
  }, [id])
  useEffect(() => {
    setTab(taskId ? 2 : 0)
    setFocusId(taskId)
    setTaskPlan('')
    setConfig(false)
    setLocalOpen(false)
    setError('')
  }, [id, taskId])
  const startChat = async (taskId?: string) => {
    if (!id || !project) return
    try {
      const snapshot = await window.api.createConversation(id, taskId)
      useAppStore.getState().hydrate(snapshot)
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
  const {
    title,
    goal,
    owner,
    tasks = [],
    assets = [],
    members = [],
    connectors = [],
    skills = [],
    experts = [],
  } = project
  const plans = projectPlans(project)
  const manage = canManageProject(project, work.me)
  const canChat = project.phase !== 'archived'
  const person = (id?: string, fallback = '未识别成员') => {
    const member = work.people?.find((p) => p.id === id)
    return member?.fullName || member?.name || fallback
  }
  const agent = (id: string) => work.agents?.find((a) => a.id === id)?.role || '当前不可用'
  const counts = [0, project.plans?.length ?? 0, tasks.length, assets.length]
  const board = groupPlans(plans)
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
        <button className="project-btn" disabled={!canChat} onClick={() => setLocalOpen(true)}>
          <Settings2 size={15} />项目工作空间
        </button>
        <button className="project-btn icon-only" title="刷新项目" onClick={() => void window.api.workList()}>
          <RefreshCw size={15} />
        </button>
        {tab !== 2 && <button className="project-btn primary" disabled={!canChat} onClick={() => void startChat()}>
          <MessageSquarePlus size={16} />
          发起项目对话
        </button>}
      </header>
      {localOpen && <LocalWorkspaceDialog key={id} id={project.id} onClose={() => setLocalOpen(false)} />}
      <nav className="project-tabs" aria-label="项目视图">
        {tabs.map((label, i) => (
          <button key={label} aria-current={tab === i ? 'page' : undefined} onClick={() => {
            if (i !== 2) setFocusId(null)
            setTab(i)
          }}>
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
            <ProjectActivity project={project} person={person} offline={!!work.error}
              onPlans={() => setTab(1)}
              onTasks={task => {
                setTaskPlan('')
                setTab(2)
                setFocusId(task ?? null)
              }} />
          )}
          {tab === 1 && (
            <ProjectPlans project={project} board={board} person={person} manage={manage}
              onTasks={plan => { setTaskPlan(plan); setTab(2) }} />
          )}
          {tab === 2 && (
            <ProjectTasks project={project} startChat={startChat} person={person} focusId={focusId}
              filter={taskPlan} onFilter={setTaskPlan} onPlans={() => setTab(1)} />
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
                项目目标
              </h3>
              <p>{goal?.trim() || '未填写项目目标'}</p>
            </section>
            {!!project.criteria?.length && <section>
              <h3><ListChecks size={16} />项目验收标准</h3>
              <ol>{project.criteria.map((item, index) => <li key={index}>{item}</li>)}</ol>
            </section>}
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
                    <dt>执行</dt>
                    <dd>{person(project.developer)}</dd>
                  </>
                )}
                {project.tester && (
                  <>
                    <dt>验证</dt>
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
                MCP 连接器 <b>{connectors.length}</b>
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
                <p>暂无可用连接器</p>
              )}
            </section>
            <section>
              <h3>
                <Hammer size={16} />
                技能 <b>{skills.length}</b>
              </h3>
              {skills.length ? (
                <ul>
                  {skills.map((id) => (
                    <li key={id}>{work.catalog?.skills?.[id]?.name || '当前不可用'}</li>
                  ))}
                </ul>
              ) : (
                <p>暂无可用技能</p>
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
                <p>暂无可用专家</p>
              )}
            </section>
          </aside>
        )}
      </div>
    </main>
  )
}
