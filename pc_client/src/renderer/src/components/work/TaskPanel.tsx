import { useAppStore } from '../../stores/app_store'
import { TeamDiscussion } from './TeamDiscussion'
import { ExecutionLink } from './TaskSignals'
import { taskStatuses } from '@shared/models/project'
import { ask } from '../AppDialog'
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, ExternalLink, MessageSquarePlus, Pencil, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { TaskRecords, useTaskChats } from './TaskRecords'
import { TaskField, TaskState, type FieldProps } from './TaskFields'
import type { TaskRow } from './taskListModel'

export function TaskPanel({ children, onClose, editing, kind = '任务' }: { kind?: string; children: ReactNode; onClose: () => void; editing: boolean }) {
  const [width, resize] = useState(440)
  useEffect(() => {
    if (editing) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.dialog-mask,.task-pop')) onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [editing, onClose])
  return <aside className="task-panel" aria-label={kind + (editing ? '表单' : '详情')} style={{width}}>
    <div role="separator" aria-orientation="vertical" aria-label={'调整'+kind+'面板宽度'} className="task-resizer"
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
  prepare: () => void
  select: (row: TaskRow) => void
  rows: TaskRow[]
  visible: TaskRow[]
}
export function TaskDetails({ personal, onClose, edit, chat, prepare, select, rows, visible, ...props }: Props) {
  const { row, busy } = props
  const { task, project } = row
  const [tab, setTab] = useState('任务信息')
  const chats = useTaskChats(row)
  const [quote, cite] = useState('')
  const discussion = useAppStore(s => (s.work.roomProtocol ?? 0) >= 2 && !s.work.error) && project.phase !== 'archived'
  const next = project.tasks?.filter(t => t.dependencies?.includes(task.id)) ?? []
  const steps = { todo:'开始执行', doing:'提交验收', review:'验收通过' }
  const advance = { todo:'doing', doing:'review', review:'done' } as const
  const stage = task.status as keyof typeof steps
  const allowed = row.editable ? taskStatuses(task) : []
  const transition = allowed.includes(advance[stage])
  async function move(status: 'doing' | 'review' | 'done') {
    const action = status === 'doing' && stage === 'review' ? '退回执行' : steps[stage]
    if (await ask({ title: action + '？', action, message: '「' + task.title + '」' +
      (row.waiting ? '还有 ' + row.waiting + ' 项前置任务未完成或不可用。' : '') +
      (status === 'done' ? '请确认交付物符合验收标准。' : '将更新项目任务状态。') })) props.update(row,{status})
  }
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
      {['任务信息','对话记录','交付结果','团队讨论'].map(t => <button key={t} aria-pressed={tab === t}
        onClick={() => setTab(t)}>{t}{t === '对话记录' && !!chats.length && <small>{chats.length}</small>}</button>)}
    </nav>
    <div className="task-panel-content" key={tab}>
      {personal && <Link className="task-link" to={link + encodeURIComponent(task.id)}>{project.title}<ExternalLink size={13}/></Link>}
      <h2>{task.title}</h2>
      {tab === '团队讨论' ? <TeamDiscussion project={project} topic={{kind:'task',id:task.id,title:task.title}}
        person={props.person} quote={quote} consume={() => cite('')}/> :
        tab !== '任务信息' ? <TaskRecords chats={chats} results={tab === '交付结果'} discuss={discussion ? text => {
          cite(text); setTab('团队讨论')
        } : undefined}/> : <>
        <div className="task-meta" data-advance={transition}>
          <TaskField {...props} field="status"/><TaskField {...props} field="priority"/>
          {transition && <div className="task-transitions">
            <button className="project-btn" disabled={busy} onClick={() => move(advance[stage])}>{steps[stage]}</button>
            {stage === 'review' && allowed.includes('doing') && <button className="project-btn" disabled={busy} onClick={() => move('doing')}>退回执行</button>}
          </div>}
          {row.editable && <button onClick={edit} disabled={busy}><Pencil size={14}/>编辑任务</button>}
        </div>
        {row.execution && <div className="task-ai-detail">
          <span>本机 AI</span><ExecutionLink value={row.execution}/>
          <button className="task-link" onClick={() => setTab('交付结果')}>查看交付</button>
          {row.execution.note && <p>{row.execution.note}</p>}
        </div>}
        <dl>
          <dt>负责人</dt><dd><TaskField {...props} field="assignee"/></dd>
          {task.rev != null && <><dt>目标计划</dt><dd><TaskField {...props} field="plan"/></dd></>}
          <dt>截止日期</dt><dd><TaskField {...props} field="due" detail/></dd>
          <dt>预计工期</dt><dd>{task.days ? task.days + ' 天' : '—'}</dd>
        </dl>
        <h3>任务说明</h3><p>{task.description || '暂无说明'}</p>
        <h3>验收标准</h3><p>{task.criteria || '暂无验收标准'}</p>
        {[{title:'前置任务', items:deps}, {title:'后续任务', items:next}].map(({title,items}) => !!items.length &&
          <section key={title}>
            <h3>{title} <small>{items.filter(t => t?.status === 'done').length} / {items.length}</small></h3>
            {items.map((dep,i) => {
              if (!dep) return <p key={i}>前置任务已不可用</p>
              const item = rows.find(r => r.project.id === project.id && r.task.id === dep.id)
              const content = <><span>{dep.title}</span><TaskState value={dep.status}/></>
              return item ? <button key={dep.id} className="task-dep" onClick={() => select(item)}>{content}</button>
                : <Link key={dep.id} className="task-dep" to={link + encodeURIComponent(dep.id)}>{content}</Link>
            })}
          </section>)}
      </>}
    </div>
    {row.chat && tab !== '团队讨论' && <div className="task-panel-foot">
      <button className="project-btn" title="把任务与验收要求放进对话草稿，确认后再发送" disabled={busy} onClick={prepare}>准备 AI 指令</button>
      <button className="project-btn primary task-start" disabled={busy} onClick={chat}><MessageSquarePlus size={16}/>发起任务对话</button>
    </div>}
  </>
}
