import { useEffect, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { canManageProject, taskPriority, taskStatus, taskStatuses, type Project, type Task } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { ask } from '../AppDialog'
import { confirmCancel } from './TaskFields'
import { phaseName } from './Phase'
import { saveTask, taskError } from './taskListModel'

type Props = {
  project: Project
  task?: Task
  planId?: string
  person: (id: string) => string
  onClose: () => void
  onSaved: (plan: string, id: string) => void
}

export function useTaskFormGuard(dirty: boolean, busy: boolean, onClose: () => void, submitKey = true) {
  const form = useRef<HTMLFormElement>(null)
  async function close() {
    if (busy || (dirty && !await ask({ title: '放弃未保存的修改？', action: '放弃修改', danger: true }))) return
    onClose()
  }

  // 编辑面板没有遮罩。切换任务、项目页签或侧栏入口前也要保护未保存的输入。
  useEffect(() => {
    const el = form.current!
    function leave(e: MouseEvent) {
      if (!(e.target instanceof Element) || el.contains(e.target) || e.target.closest('.ui-dialog,.dialog-mask')) return
      const target = e.target.closest<HTMLElement>('a,button,tr,.task-card')
      if (!target || !target.matches('a, .task-card, .task-card button, .task-quick-add, .plan-add, .task-panel button, .nav-row, .recent-list button, .project-tabs button, .project-back, .tasks-row, .tasks-row button, .tasks-list .primary, .win-close')) return
      if (!dirty && !busy) { onClose(); return }
      e.preventDefault()
      e.stopPropagation()
      if (!busy) void ask({ title: '放弃未保存的修改？', action: '放弃修改', danger: true }).then(ok => {
        if (!ok) return
        onClose()
        requestAnimationFrame(() => { if (target.isConnected) target.click() })
      })
    }
    function keys(e: KeyboardEvent) {
      if (e.isComposing || document.querySelector('.dialog-mask,.task-pop')) return
      if (e.key === 'Escape') void close()
      if (submitKey && (e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); el.requestSubmit() }
    }
    document.addEventListener('click', leave, true)
    window.addEventListener('keydown', keys)
    return () => {
      document.removeEventListener('click', leave, true)
      window.removeEventListener('keydown', keys)
    }
  }, [dirty, busy, onClose, submitKey])

  return { form, close }
}

export function TaskEditor({ project, task, planId, person, onClose, onSaved }: Props) {
  const { me, people, error: offline } = useAppStore(s => s.work)
  const { tasks = [], plans = [], members = [] } = project
  const [plan, setPlan] = useState(task?.plan || planId || (plans.length === 1 ? plans[0].id : ''))
  const [status, setStatus] = useState(task?.status ?? 'todo')
  const [owner, setOwner] = useState(task?.assignee ?? '')
  const [deps, setDeps] = useState(task?.dependencies ?? [])
  const [query, search] = useState('')
  const [dirty, mark] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const { form, close } = useTaskFormGuard(dirty, busy, onClose)
  const stale = task && !tasks.some(t => t.id === task.id && t.rev === task.rev)
  const states = taskStatuses(task)
  const readOnly = !!offline || !canManageProject(project, me) || !!stale || !states.length
  const candidates = tasks.filter(t => t.rev != null && t.id !== task?.id)
  const cancelling = status === 'cancelled' && status !== task?.status
  const invalidOwner = !!owner && (!members.includes(owner) || people?.some(p => p.id === owner && p.disabled))
  const missing = deps.filter(id => !candidates.some(t => t.id === id))
  const title = task ? '编辑任务' : '新建任务'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (readOnly || busy || (task && !dirty)) return
    const fields = new FormData(event.currentTarget)
    const value = (key: string) => String(fields.get(key) ?? '').trim()
    if (!value('title')) return fail('请填写任务名称')
    if (!value('criteria')) return fail('请填写验收标准')
    if (!plans.some(p => p.id === plan)) return fail('请选择关联目标计划')
    if (invalidOwner) return fail('原负责人已不可用，请重新选择负责人')
    if (missing.length) return fail('请核对已不可用的前置任务')
    if (cancelling && !await confirmCancel()) return
    setBusy(true)
    fail('')
    try {
      const id = await saveTask(project, {
        id: task?.id, rev: task?.rev, plan, status, title: value('title'), assignee: owner || null,
        due: value('due') || null, priority: value('priority') as Task['priority'], days: Number(value('days')),
        criteria: value('criteria'), description: value('description'), dependencies: deps,
      })
      onSaved(plan, id)
    } catch (e) {
      fail(taskError(e))
    } finally {
      setBusy(false)
    }
  }

  return <form className="ui-form task-editor" aria-label={title} ref={form} onSubmit={submit}
    onChange={e => { if ((e.target as HTMLInputElement).name !== 'search') mark(true); fail('') }}>
    <header className="task-panel-head">
      <strong>{title}</strong>
      <button type="button" aria-label="关闭" onClick={close} disabled={busy}><X size={17}/></button>
    </header>
    <div className="task-panel-content">
      <fieldset disabled={busy}>
        <label>任务名称
          <input autoFocus required readOnly={readOnly} name="title" maxLength={160} defaultValue={task?.title} placeholder="要完成什么工作？" />
        </label>
        <label>任务说明
          <textarea rows={3} name="description" required={!!task?.description} maxLength={2000} readOnly={readOnly}
            defaultValue={task?.description} placeholder="补充执行细节和交付要求（可选）" />
        </label>
        <label>验收标准
          <textarea rows={3} name="criteria" required maxLength={1000} readOnly={readOnly}
            defaultValue={task?.criteria} placeholder="如何判断任务已完成？" />
        </label>
        <div className="task-fields">
          <label>关联目标计划
            <select required disabled={readOnly} name="plan" value={plan} onChange={e => setPlan(e.target.value)}>
              <option value="">选择目标计划</option>
              {plans.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
          <label>负责人
            <select name="assignee" disabled={readOnly} value={owner} onChange={e => setOwner(e.target.value)}>
              <option value="">未指派</option>
              {owner && !members.includes(owner) && <option value={owner} disabled>{person(owner)}（已退出）</option>}
              {members.map(id => <option key={id} value={id} disabled={people?.some(p => p.id === id && p.disabled)}>
                {person(id)}
              </option>)}
            </select>
          </label>
          <label>任务状态
            <select name="status" value={status} disabled={readOnly || !task} onChange={e => setStatus(e.target.value)}>
              {states.map(s => <option key={s} value={s}>{taskStatus[s]}</option>)}
            </select>
          </label>
          <label>优先级
            <select name="priority" disabled={readOnly} defaultValue={task?.priority ?? 'normal'}>
              {Object.entries(taskPriority).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>工期（天）<input type="number" name="days" readOnly={readOnly} required min={1} max={365} defaultValue={task?.days ?? 1} /></label>
          <label>截止日期<input type="date" name="due" readOnly={readOnly} defaultValue={task?.due ?? ''} /></label>
        </div>
        {(!!candidates.length || !!missing.length) && <details className="task-dependencies" open={!!task?.dependencies?.length}>
          <summary>前置任务</summary>
          <input type="search" name="search" aria-label="搜索前置任务" placeholder="搜索前置任务" onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} value={query} onChange={e => search(e.target.value)}/>
          {missing.map(id => <label key={id}><input type="checkbox" checked disabled={readOnly}
            onChange={() => setDeps(deps.filter(d => d !== id))}/>已不可用，取消勾选以移除</label>)}
          {candidates.filter(t => t.title.toLowerCase().includes(query.trim().toLowerCase())).map(t => <label key={t.id}>
            <input type="checkbox" disabled={readOnly} checked={deps.includes(t.id)} onChange={e =>
              setDeps(e.target.checked ? [...deps, t.id] : deps.filter(id => id !== t.id))}/>
            {t.title} · {phaseName(t.status)}
          </label>)}
        </details>}
      </fieldset>
      {!task && tasks.some(t => t.rev == null) && <p className="ui-message">创建首条独立任务后，云端将以独立任务替代原有的流程步骤展示。</p>}
    </div>
    {readOnly ? <p role="alert">{stale ? '任务已被修改，请保留需要的内容，关闭后重新查看。' :
      offline ? '暂时无法访问云端，请刷新项目后再试。' : '当前任务已无法编辑。'}</p> : error && <p role="alert">{error}</p>}
    <div className="task-panel-foot">
      <button type="button" className="project-btn" onClick={close} disabled={busy}>{readOnly ? '关闭面板' : '取消'}</button>
      {!readOnly && <button className={'project-btn ' + (cancelling ? 'cancel-task' : 'primary')} disabled={busy || (!!task && !dirty)}>
        {busy ? '提交中…' : !task ? '创建任务' : cancelling ? '取消任务' : '保存更改'}
      </button>}
    </div>
  </form>
}
