import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, ExternalLink, MessageSquarePlus, Pencil, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { TaskRecords, useTaskChats } from './TaskRecords'
import { TaskField, TaskState, type FieldProps } from './TaskFields'
import type { TaskRow } from './taskListModel'

export function TaskPanel({ children, onClose, editing }: { children: ReactNode; onClose: () => void; editing: boolean }) {
  const [width, resize] = useState(440)
  useEffect(() => {
    if (editing) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.dialog-mask,.task-pop')) onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [editing, onClose])
  return <aside className="task-panel" aria-label={editing ? '任务表单' : '任务详情'} style={{width}}>
    <div role="separator" aria-orientation="vertical" aria-label="调整任务面板宽度" className="task-resizer"
      onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const right = e.currentTarget.parentElement!.getBoundingClientRect().right
        resize(Math.max(400, Math.min(640, right - e.clientX)))
      }}/>
    {children}
  </aside>
}

type Props = FieldProps & {
  personal: boolean
  onClose: () => void
  edit: () => void
  chat: () => void
  select: (row: TaskRow) => void
  rows: TaskRow[]
  visible: TaskRow[]
}
export function TaskDetails({ personal, onClose, edit, chat, select, rows, visible, ...props }: Props) {
  const { row, busy } = props
  const { task, project } = row
  const [tab, setTab] = useState('任务信息')
  const chats = useTaskChats(row)
  const index = visible.findIndex(item => item.key === row.key)
  const link = '/projects/' + encodeURIComponent(project.id) + '?task='
  const deps = (task.dependencies ?? []).map(id => project.tasks?.find(t => t.id === id))
  return <>
    <header className="task-panel-head">
      <strong>{task.rev == null ? '流程步骤' : '任务详情'}</strong>
      <button title="上一条" disabled={index <= 0} onClick={() => select(visible[index - 1])}><ChevronUp size={16}/></button>
      <button title="下一条" disabled={index < 0 || index === visible.length - 1} onClick={() => select(visible[index + 1])}><ChevronDown size={16}/></button>
      <button aria-label="关闭" title="关闭" onClick={onClose}><X size={17}/></button>
    </header>
    <nav className="task-panel-tabs" aria-label="任务详情视图">
      {['任务信息','对话记录','交付结果'].map(t => <button key={t} aria-pressed={tab === t}
        onClick={() => setTab(t)}>{t}{t === '对话记录' && !!chats.length && <small>{chats.length}</small>}</button>)}
    </nav>
    <div className="task-panel-content" key={tab}>
      {personal && <Link className="task-link" to={link + encodeURIComponent(task.id)}>{project.title}<ExternalLink size={13}/></Link>}
      <h2>{task.title}</h2>
      {tab !== '任务信息' ? <TaskRecords chats={chats} results={tab === '交付结果'}/> : <>
        <div className="task-meta">
          <TaskField {...props} field="status"/><TaskField {...props} field="priority"/>
          {row.editable && <button onClick={edit} disabled={busy}><Pencil size={14}/>编辑任务</button>}
        </div>
        <dl>
          <dt>负责人</dt><dd><TaskField {...props} field="assignee"/></dd>
          {task.rev != null && <><dt>目标计划</dt><dd><TaskField {...props} field="plan"/></dd></>}
          <dt>截止日期</dt><dd><TaskField {...props} field="due" detail/></dd>
          <dt>预计工期</dt><dd>{task.days ? task.days + ' 天' : '—'}</dd>
        </dl>
        <h3>任务说明</h3><p>{task.description || '暂无说明'}</p>
        <h3>验收标准</h3><p>{task.criteria || '暂无验收标准'}</p>
        {!!deps.length && <>
          <h3>前置任务 <small>{deps.filter(t => t?.status === 'done').length} / {deps.length}</small></h3>
          {deps.map((dep, i) => {
            if (!dep) return <p key={i}>前置任务已不可用</p>
            const item = rows.find(r => r.project.id === project.id && r.task.id === dep.id)
            const content = <><span>{dep.title}</span><TaskState value={dep.status}/></>
            return item ? <button key={dep.id} className="task-dep" onClick={() => select(item)}>{content}</button>
              : <Link key={dep.id} className="task-dep" to={link + encodeURIComponent(dep.id)}>{content}</Link>
          })}
        </>}
      </>}
    </div>
    {row.chat && <div className="task-panel-foot">
      <button className="project-btn primary task-start" disabled={busy} onClick={chat}><MessageSquarePlus size={16}/>发起任务对话</button>
    </div>}
  </>
}
