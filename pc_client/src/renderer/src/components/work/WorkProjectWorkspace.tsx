import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ChatComposer } from '../conversation/ChatComposer'
import { useAppStore } from '../../stores/app_store'
import { MaterialIcon } from '../ui/MaterialIcon'

const tabs = [
  { id: 0, label: '动态', icon: 'forumOutlined' as const },
  { id: 1, label: '计划', icon: 'viewKanbanOutlined' as const },
  { id: 2, label: '任务', icon: 'checklistRtlOutlined' as const },
  { id: 3, label: '资产', icon: 'folderOpenOutlined' as const },
] as const

const planCols = [
  ['todo', '待开始'],
  ['doing', '进行中'],
  ['paused', '已暂停'],
  ['done', '已完成'],
] as const

function listOf(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? (value as Array<Record<string, unknown>>) : []
}

export function WorkProjectWorkspace() {
  const { id } = useParams()
  const navigate = useNavigate()
  const work = useAppStore((s) => s.work)
  const project = (work.projects ?? []).find((p) => String(p.id) === id)
  const [tab, setTab] = useState(0)
  const feed = listOf(project?.feed)
  const plans = listOf(project?.planItems)
  const tasks = listOf(project?.tasks)
  const assets = listOf(project?.assets)
  const members = listOf(project?.members)
  const connectors = Array.isArray(project?.connectors) ? project!.connectors : []
  const experts = listOf(project?.experts)
  const counts = [feed.length, plans.length, tasks.length, assets.length]
  const title = String(project?.title ?? '未命名项目')
  const doing = plans.find((item) => item.status === 'doing')
  const contextLabel = String(doing?.title ?? title)

  return (
    <div className="work-page project-workspace">
      <header className="project-head">
        <button type="button" className="ghost" title="返回全部项目" onClick={() => navigate('/projects')}>
          <MaterialIcon name="arrowBack" size={18} />
        </button>
        <div>
          <div className="project-title-row">
            <h1>{title}</h1>
            <span className="chip selected">我参与</span>
          </div>
          <p className="footnote">
            {members.length} 位成员 · {connectors.length} 个连接器
          </p>
        </div>
        <button type="button" className="outline-btn">
          <MaterialIcon name="tune" size={16} /> 配置
        </button>
        <button type="button" className="accent-btn">
          <MaterialIcon name="personAddAlt1Outlined" size={16} /> 邀请
        </button>
      </header>
      <div className="project-tabs">
        {tabs.map((item) => (
          <button key={item.id} type="button" className={tab === item.id ? 'selected' : ''} onClick={() => setTab(item.id)}>
            <MaterialIcon name={item.icon} size={15} />
            {item.label}
            {counts[item.id] > 0 && <em>{counts[item.id]}</em>}
          </button>
        ))}
      </div>
      <div className="project-body">
        <div className="project-main">
          {tab === 0 && (
            <section className="project-pane">
              <div className="project-toolbar">
                <span>{feed.length === 0 ? '项目动态' : `${feed.length} 条动态`}</span>
                <button type="button" className="ghost">
                  发布留言
                </button>
              </div>
              {feed.length === 0 ? (
                <div className="project-empty">
                  <div className="project-empty-icon">
                    <MaterialIcon name="forumOutlined" size={22} />
                  </div>
                  <strong>还没有项目动态</strong>
                  <p>发布第一条留言，同步进展、风险与需要协同的事项。</p>
                  <button type="button" className="outline-btn">
                    发布留言
                  </button>
                </div>
              ) : (
                feed.map((item, i) => (
                  <article key={i} className="project-card-block">
                    <strong>{String(item.name ?? '成员')}</strong>
                    <p>{String(item.text ?? '')}</p>
                  </article>
                ))
              )}
            </section>
          )}
          {tab === 1 && (
            <section className="project-pane">
              <div className="project-toolbar">
                <span>{plans.length === 0 ? '计划看板' : `${plans.length} 项计划`}</span>
                <button type="button" className="ghost">
                  <MaterialIcon name="add" size={14} /> 新建待办
                </button>
              </div>
              <div className="kanban">
                {planCols.map(([status, label]) => (
                  <div key={status} className="kanban-col">
                    <strong>{label}</strong>
                    {plans.filter((item) => item.status === status).length === 0 ? (
                      <p className="muted">暂无事项</p>
                    ) : (
                      plans
                        .filter((item) => item.status === status)
                        .map((item) => (
                          <div key={String(item.id)} className="project-card-block">
                            {String(item.title ?? '')}
                          </div>
                        ))
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
          {tab === 2 && (
            <section className="project-pane">
              <div className="project-toolbar">
                <span>{tasks.length === 0 ? '执行任务' : `${tasks.length} 个任务`}</span>
              </div>
              {tasks.length === 0 ? (
                <div className="project-empty">
                  <div className="project-empty-icon">
                    <MaterialIcon name="checklistRtlOutlined" size={22} />
                  </div>
                  <strong>还没有执行任务</strong>
                  <p>在云端或客户端派发任务后，可在此跟踪领取、执行与验收。</p>
                </div>
              ) : (
                tasks.map((task) => (
                  <article key={String(task.id)} className="project-card-block">
                    {String(task.title ?? '')}
                  </article>
                ))
              )}
            </section>
          )}
          {tab === 3 && (
            <section className="project-pane">
              <div className="project-toolbar">
                <span>{assets.length === 0 ? '项目资产' : `${assets.length} 项资产`}</span>
                <>
                  <button type="button" className="ghost">
                    新建文件夹
                  </button>
                  <button type="button" className="accent-btn">
                    登记文件
                  </button>
                </>
              </div>
              {assets.length === 0 ? (
                <div className="project-empty">
                  <div className="project-empty-icon">
                    <MaterialIcon name="folderOpenOutlined" size={22} />
                  </div>
                  <strong>还没有项目资产</strong>
                  <p>登记文件夹或文件元数据，团队资料统一沉淀在云端项目中。</p>
                  <button type="button" className="outline-btn">
                    登记文件
                  </button>
                </div>
              ) : (
                assets.map((asset) => (
                  <article key={String(asset.id)} className="project-card-block">
                    {String(asset.name ?? '')}
                  </article>
                ))
              )}
            </section>
          )}
          <div className="composer-dock">
            <ChatComposer hintText="输入消息，或描述需要协同处理的事项…" contextLabel={contextLabel} />
          </div>
        </div>
        <aside className="project-config">
          <div className="project-config-head">
            <h2>项目配置</h2>
            <button type="button" className="ghost" title="编辑配置">
              <MaterialIcon name="tune" size={18} />
            </button>
          </div>
          <p className="footnote">指令、连接器与能力在此统一维护，变更即时同步云端。</p>
          <div className="config-section">
            <strong>指令</strong>
            <p className="muted">{String(project?.goal ?? '').trim() || '尚未填写项目指令。点击编辑补充角色、目标与输出约束。'}</p>
          </div>
          <div className="config-section">
            <strong>连接器</strong>
            <p className="muted">{connectors.length === 0 ? '未绑定连接器' : `${connectors.length} 个连接器`}</p>
          </div>
          <div className="config-section">
            <strong>专家</strong>
            <p className="muted">{experts.length === 0 ? '未绑定专家' : `${experts.length} 位专家`}</p>
          </div>
        </aside>
      </div>
    </div>
  )
}
