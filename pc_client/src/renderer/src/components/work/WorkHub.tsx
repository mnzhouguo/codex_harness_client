import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CheckCheck, ChevronRight, ListChecks, RefreshCw, Search } from 'lucide-react'
import { useAppStore } from '../../stores/app_store'
import { Phase } from './Phase'

const filters = ['全部', '待处理', '执行中', '待确认', '等待前置', '已完成', '已取消']
const stages: Record<string, string> = {
  done: '已完成',
  cancelled: '已取消',
  running: '执行中',
  doing: '执行中',
  review: '待确认',
  share: '待确认',
  waiting: '等待前置',
}
export function WorkHub() {
  const work = useAppStore((s) => s.work)
  const [filter, setFilter] = useState('全部')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const refresh = async () => {
    setLoading(true)
    try {
      await window.api.workList()
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void refresh()
  }, [])
  const tasks = (work.projects ?? []).flatMap((p) =>
    (p.tasks ?? [])
      .filter((t) => t.assignee === work.me)
      .map((t) => ({
        ...t,
        project: String(p.id),
        projectTitle: String(p.title),
        planTitle: p.plans?.find(plan => plan.id === t.plan)?.title,
        stage: stages[t.status] ?? '待处理',
      })),
  )
  const matched = tasks.filter((t) =>
    [t.title, t.projectTitle, t.planTitle].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const visible = matched.filter((t) => filter === '全部' || t.stage === filter)
  const count = tasks.filter((t) => t.stage === '待处理' || t.stage === '待确认').length
  return (
    <main className="work-page tasks-home">
      <header>
        <div>
          <h1>我的任务</h1>
          <p>
            {work.error ||
              (tasks.length
                ? '共 ' + tasks.length + ' 项工作，' + count + ' 项待处理或确认'
                : '查看分配给你的工作和验收事项')}
          </p>
        </div>
        <button className="outline-btn" aria-label="刷新任务" disabled={loading} onClick={refresh}>
          <RefreshCw size={15} />
          {loading ? '刷新中' : '刷新'}
        </button>
      </header>
      <section className="task-table" aria-label="个人任务" aria-busy={loading}>
        <div className="task-tools">
          <div className="task-filters" role="group" aria-label="按状态筛选">
            {filters.map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f}
                <span>{f === '全部' ? matched.length : matched.filter((t) => t.stage === f).length}</span>
              </button>
            ))}
          </div>
          <label className="search-pill">
            <Search size={16} />
            <input
              type="search"
              aria-label="搜索任务"
              placeholder="搜索任务、项目或目标计划"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        {visible.length > 0 ? (
          <>
            <div className="task-columns" aria-hidden="true">
              <span>工作事项</span>
              <span>所属项目</span>
              <span>当前状态</span>
            </div>
            <div className="personal-list">
              {visible.map((t) => (
                <button
                  key={t.id}
                  onClick={() => navigate('/projects/' + t.project + '?task=' + encodeURIComponent(t.id))}
                >
                  <strong>
                    {t.status === 'done' ? <CheckCheck size={17} /> : <ListChecks size={17} />}
                    {t.title}
                  </strong>
                  <span className="task-project">{t.projectTitle}{t.planTitle && ' · ' + t.planTitle}</span>
                  <Phase value={t.status} />
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="task-empty" role="status">
            <ListChecks size={28} />
            {loading
              ? '正在加载任务…'
              : work.error
                ? '加载失败，请刷新重试'
                : tasks.length
                  ? '没有符合条件的任务'
                  : '暂无分配给你的任务'}
            {tasks.length > 0 ? (
              <button
                onClick={() => {
                  setFilter('全部')
                  setQuery('')
                }}
              >
                清除筛选
              </button>
            ) : (
              <Link to="/projects">前往项目</Link>
            )}
          </div>
        )}
      </section>
    </main>
  )
}
