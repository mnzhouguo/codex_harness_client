import { useRef, useState, type FormEvent } from 'react'
import { X, Zap } from 'lucide-react'
import { taskPriority, type Project, type Task } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { saveTask, taskError } from './taskListModel'
import { useTaskFormGuard } from './TaskEditor'

type Props = {
  projects: Project[]
  personal: boolean
  defaults: Partial<Task>
  person: (id: string) => string
  onClose: () => void
  onCreated: (project: Project, id: string, planId: string, repeat: boolean) => void
}

export function TaskQuickCreate({ projects, personal, defaults, person, onCreated, onClose }: Props) {
  const { me, people } = useAppStore(s => s.work)
  const [projectId, select] = useState(projects.length === 1 ? projects[0].id : '')
  const project = projects.find(p => p.id === projectId)
  const plans = project?.plans ?? []
  const [dirty, mark] = useState(false)
  const [busy, saving] = useState(false)
  const [error, fail] = useState('')
  const { form, close } = useTaskFormGuard(dirty, busy, onClose, false)
  const title = useRef<HTMLInputElement>(null)
  const criteria = useRef<HTMLInputElement>(null)
  const again = useRef<HTMLButtonElement>(null)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !project) return
    const data = new FormData(e.currentTarget)
    const repeat = (e.nativeEvent as SubmitEvent).submitter === again.current
    const value = (key: string) => String(data.get(key) ?? '').trim()
    if (!value('title') || !value('criteria')) return fail('请填写任务名称和验收标准')
    saving(true)
    fail('')
    try {
      const id = await saveTask(project, {
        title: value('title'), criteria: value('criteria'), status: 'todo', plan: value('plan'),
        priority: value('priority') as Task['priority'], assignee: personal ? me! : value('owner') || null,
        due: value('due') || null,
      })
      if (repeat) {
        if (!title.current || !criteria.current) return
        title.current.value = ''
        criteria.current.value = ''
        mark(false)
        requestAnimationFrame(() => title.current?.focus())
      }
      onCreated(project, id, value('plan'), repeat)
    } catch (err) { fail(taskError(err)) }
    finally { saving(false) }
  }

  return <form className="task-quick" aria-label="快捷创建" ref={form} onSubmit={submit}
    onChange={() => { mark(true); fail('') }}
    onKeyDown={e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
        e.preventDefault()
        if (!busy) form.current?.requestSubmit(again.current!)
      }
    }}>
    <fieldset disabled={busy}>
      <div><Zap size={15}/>
        <input ref={title} name="title" required autoFocus maxLength={160} aria-label="快捷任务名称" placeholder="任务名称"/>
        <input ref={criteria} name="criteria" required maxLength={1000} aria-label="快捷验收标准" placeholder="验收标准"/>
        <button type="button" aria-label="关闭快捷创建" onClick={close}><X size={16}/></button>
      </div>
      <div>
        {personal && <select required aria-label="所属项目" value={projectId} onChange={e => select(e.target.value)}>
          <option value="">选择项目</option>{projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>}
        <select name="plan" required aria-label="关联目标计划" key={projectId} defaultValue={defaults.plan || (plans.length === 1 ? plans[0].id : '')}>
          <option value="">选择目标计划</option>{plans.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
        {personal ? <span>指派给我</span> : <select name="owner" aria-label="负责人" defaultValue={defaults.assignee ?? ''}>
          <option value="">未指派</option>{project?.members?.map(id =>
            <option key={id} value={id} disabled={people?.some(p => p.id === id && p.disabled)}>{person(id)}</option>)}
        </select>}
        <select name="priority" aria-label="优先级" defaultValue={defaults.priority ?? 'normal'}>
          {Object.entries(taskPriority).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input type="date" name="due" aria-label="截止日期" defaultValue={defaults.due ?? ''}/>
        <div className="task-quick-submit">
          <button className="project-btn primary" disabled={!project}>{busy ? '创建中…' : '创建'}</button>
          <button className="project-btn" ref={again} disabled={!project} title="Ctrl + Enter">创建并继续</button>
        </div>
      </div>
    </fieldset>
    {project?.tasks?.some(t => t.rev == null) && <small>创建首条独立任务后，云端将以独立任务替代原有流程步骤。</small>}
    {error && <span role="alert">{error}</span>}
  </form>
}
