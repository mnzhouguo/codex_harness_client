import { useNewTasks } from './ProjectAlert'
import { useProjectPreferences } from './projectPreferences'
import { ProjectAssets } from './ProjectAssets'
import { LocalWorkspaceDialog } from './LocalWorkspaceDialog'
import {
  FolderClosed,
  RefreshCw,
  Settings2,
  Star,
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
import { ProjectPlans } from './ProjectPlans'
import { TaskList } from './TaskList'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { openNewConversation, useAppStore } from '../../stores/app_store'
import { ProjectActivity } from './ProjectActivity'

import { ProjectRoom } from './ProjectRoom'
import { useInbox, type RoomRef } from './room'
import { notify } from '../AppDialog'

const tabs = ['沟通', '动态', '目标计划', '任务', '资产']

export function WorkProjectWorkspace() {
  const { id } = useParams()
  const navigate = useNavigate()
  const work = useAppStore((s) => s.work)
  const project = work.projects?.find((p) => p.id === id)
  const { focusedId, update } = useProjectPreferences()
  const focused = focusedId === id
  const [params] = useSearchParams()
  const taskId = params.get('task')
  const room = params.get('room')
  const {key} = useLocation()
  const entry = taskId ? 3 : room ? 0 : 1
  const [tab, setTab] = useState(entry)
  const [linked, setLinked] = useState<{from:'room' | 'activity'; id:string}>()
  const opening = useRef(0)
  const sourceTab = linked?.from === 'room' ? 0 : 1
  function returnToSource() {
    setLinked(undefined)
    setFocusId(null)
    setTaskPlan(undefined)
    setTab(sourceTab)
  }
  function openActivityTarget(tab:2 | 3, target?:string) {
    setLinked(target ? {from:'activity',id:target} : undefined)
    setConfig(false)
    setFocusId(tab === 3 && target ? target : null)
    setTaskPlan(tab === 3 ? '' : undefined)
    setTab(tab)
  }
  const openReference = useCallback(async (ref: RoomRef) => {
    const token = ++opening.current
    try {
      // Recheck membership and retrieve the latest project state before opening an old link.
      const before = useAppStore.getState().work
      const fresh = await window.api.workList()
      if (token !== opening.current || fresh.me !== work.me) return
      if (fresh.error) throw Error(fresh.error)
      const current = fresh.projects?.find(p => p.id === id)
      if (!current) return notify('项目已删除或你已不在项目中。')
      if (ref.kind === 'member') {
        const user = fresh.people?.find(p => p.id === ref.id)
        if (!user || ![current.owner, current.developer, current.tester, ...(current.members ?? [])].includes(ref.id))
          return notify('该成员已退出项目。')
        return notify([user.name, user.position].filter(Boolean).join(' · '), user.fullName || '项目成员')
      }
      const exists = ref.kind === 'file' ? current.assets?.some(a => a.id === ref.id && a.kind === 'file')
        : ref.kind === 'plan' ? current.plans?.some(p => p.id === ref.id)
        : current.tasks?.some(t => t.id === ref.id)
      if (!exists) return notify('引用的内容已删除或当前无权查看。', '无法打开引用')
      const state = useAppStore.getState()
      if (state.work.me !== work.me) return
      // 新增的对象可能先收到消息，再收到主进程推送的项目快照。
      if (state.work === before) useAppStore.setState({ work: fresh })
      setTaskPlan('')
      setConfig(false)
      setFocusId(ref.kind === 'task' ? ref.id : null)
      setLinked({from:'room',id:ref.id})
      setTab(ref.kind === 'file' ? 4 : ref.kind === 'plan' ? 2 : 3)
    } catch {
      if (token === opening.current) notify('暂时无法获取项目内容，请检查网络后重试。', '无法打开引用')
    }
  }, [id, work.me])
  const [roomTarget, setRoomTarget] = useState(Number(room))
  const newTasks = useNewTasks(id ?? '')
  const inbox = useInbox(s => s.rooms.find(r => r.project === id))
  const [taskPlan, setTaskPlan] = useState<string>()
  const [focusId, setFocusId] = useState(taskId)
  const [showConfig, setConfig] = useState(false)
  const [localOpen, setLocalOpen] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.api.workList()
  }, [id])
  useEffect(() => {
    setLinked(undefined)
    setRoomTarget(Number(room))
    setTab(entry)
    setFocusId(taskId)
    setTaskPlan(undefined)
    setConfig(false)
    setLocalOpen(false)
    setError('')
    return () => { opening.current++ }
  }, [id, taskId, entry, room, key, work.me])
  const startChat = async (taskId?: string) => {
    if (!id || !project) return
    try {
      await openNewConversation(id, taskId)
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
  const manage = canManageProject(project, work.me)
  const canChat = project.phase !== 'archived'
  const peopleById = new Map(work.people?.map(p => [p.id, p]))
  const person = (id?: string, fallback = '未识别成员') => {
    const member = peopleById.get(id ?? '')
    return member?.fullName || member?.name || fallback
  }
  const agent = (id: string) => work.agents?.find((a) => a.id === id)?.role || '当前不可用'
  const counts = [inbox?.unread ?? 0, 0, project.plans?.length ?? 0, tasks.length, assets.length]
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
          全部项目
        </button>
        <span aria-hidden="true">/</span>
        <h1 title={title}>{title || '未命名项目'}</h1>
        <button
          className="project-follow"
          aria-pressed={focused}
          title={focused ? '取消关注，点击「项目」时显示全部项目' : '关注后，点击「项目」直接进入此项目'}
          onClick={() => update({ focusedId: focused ? undefined : project.id })}
        >
          <Star size={15} />
          {focused ? '已关注' : '关注当前项目'}
        </button>
        <span className="project-members">
          <span className="project-role">{owner && owner === work.me ? '我创建' : '我参与'}</span>
          <Users size={15} />
          {members.length} 位成员
        </span>
        {linked && <button className="project-btn" onClick={returnToSource}>返回{tabs[sourceTab]}</button>}
        <button className="project-btn" disabled={!canChat} onClick={() => setLocalOpen(true)}>
          <Settings2 size={15} />项目工作空间
        </button>
        <button className="project-btn icon-only" title="刷新项目" onClick={() => void window.api.workList()}>
          <RefreshCw size={15} />
        </button>
        {tab !== 2 && tab !== 3 && <button className="project-btn primary" disabled={!canChat} onClick={() => void startChat()}>
          <MessageSquarePlus size={16} />
          发起项目对话
        </button>}
      </header>
      {localOpen && <LocalWorkspaceDialog key={id} id={project.id} onClose={() => setLocalOpen(false)} />}
      <nav className="project-tabs" aria-label="项目视图">
        {tabs.map((label, i) => (
          <button key={label} aria-current={tab === i ? 'page' : undefined} onClick={() => {
            opening.current++
            if (linked && i === sourceTab) return returnToSource()
            if (linked && i === tab) return
            setLinked(undefined)
            if (i !== 3) { setFocusId(null); setTaskPlan(undefined) }
            if (i === 0) setRoomTarget(inbox?.mention || 0)
            setTab(i)
          }}>
            <span>{label}</span>
            {i === 0 && !!inbox?.mention && <small className="room-mention">@我</small>}
            {i === 3 && !!newTasks?.length && <i className="task-unread" title="有新任务" />}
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
          className={tab === 0 ? 'project-pane room-pane' : tab === 4 ? 'project-pane asset-pane' : 'project-pane tasks-pane'}
          aria-label={tabs[tab]}
        >
          {(tab === 0 || linked?.from === 'room') && <ProjectRoom key={work.me + ':' + roomTarget} project={project} person={person}
            inbox={inbox} target={roomTarget} hidden={!!linked} onOpen={openReference} />}
          {tab === 1 && (
            <ProjectActivity project={project} person={person} offline={!!work.error}
              config={showConfig} hideConfig={() => setConfig(false)}
              onPlans={plan => openActivityTarget(2,plan)} onTasks={task => openActivityTarget(3,task)} />
          )}
          {tab === 2 && (
            <ProjectPlans initialId={linked?.id} onReturn={linked && returnToSource} project={project} person={person} manage={manage}
              config={showConfig} hideConfig={() => setConfig(false)}
              onTasks={(plan,task) => { setLinked(undefined); setTaskPlan(plan); setFocusId(task ?? null); setConfig(false); setTab(3) }} />
          )}
          {tab === 3 && (
            <TaskList onReturn={linked && returnToSource} project={project} focusId={focusId} planId={taskPlan}
              config={showConfig} hideConfig={() => setConfig(false)} onPlans={() => { setTaskPlan(undefined); setFocusId(null); setTab(2) }} />
          )}
          {tab === 4 && (
            <ProjectAssets
              key={id}
              initialId={linked?.id}
              onReturn={linked && returnToSource}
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
              <button className="project-btn" disabled={!canChat} onClick={() => setLocalOpen(true)}><Folder size={15} />对话的文件存储目录</button>
            </section>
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
                  {connectors.map(key => {
                    const item = work.catalog?.connectors?.[key]
                    const roles = work.agents?.filter(a => a.connectorIds?.includes(key) &&
                      project.experts?.some(e => e.id === a.id)).map(a => a.role)
                    return <li key={key} title={item?.description}>
                      {item?.name || '未命名连接器'}
                      <small>{!item?.ready ? '待配置' : item.autoEnable ? '默认启用' : '可独立选择'}</small>
                      {!!roles?.length && <small>{roles.join('、')}</small>}
                    </li>
                  })}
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
