import { useEffect, useState } from 'react'
import { useAppStore } from '../../stores/app_store'
import { MaterialIcon } from '../ui/MaterialIcon'

const filters = ['全部', '待处理', '执行中', '待确认', '已完成']

export function WorkHub() {
  const work = useAppStore((s) => s.work)
  const [filter, setFilter] = useState('全部')
  useEffect(() => {
    void window.api.workList().then((w) => useAppStore.setState({ work: w as never }))
  }, [])
  return (
    <div className="work-page tasks-home">
      <div className="board-head">
        <div>
          <h1>我的任务</h1>
          <div className="work-status">
            <span className={`dot ${work.error ? 'danger' : ''}`} />
            {work.error || (work.me ? '节点在线 · 在项目中授权本机接单' : '连接任务平台…')}
          </div>
        </div>
        <button type="button" className="ghost" onClick={() => void window.api.workList()}>
          <MaterialIcon name="refresh" size={20} />
        </button>
      </div>
      <div className="board-divider" />
      <div className="tasks-body">
        <aside className="task-side">
          <div className="chip-row">
            {filters.map((f) => (
              <button
                key={f}
                type="button"
                className={`filter-chip ${filter === f ? 'selected' : ''}`}
                onClick={() => setFilter(f)}
              >
                {filter === f && <MaterialIcon name="check" size={18} />}
                {f}
              </button>
            ))}
          </div>
          <p className="footnote">复制成员编号，由云端项目负责人添加成员并派发任务。</p>
        </aside>
        <div className="task-main">选择左侧任务处理</div>
      </div>
    </div>
  )
}
