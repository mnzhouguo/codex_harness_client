import { useState, type FormEvent } from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { canManageProject, taskPriority, taskStatus, taskStatuses, type Project, type Task } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { AppDialog, ask } from '../AppDialog'
import { Phase, phaseName } from './Phase'

type Props = {
  project: Project
  task?: Task
  planId: string
  startChat: (id: string) => void
  person: (id: string) => string
  onClose: (savedPlan?: string) => void
}

export function TaskDialog({ project, task, planId, person, onClose, startChat }: Props) {
  const { me, people, error: offline } = useAppStore(s => s.work)
  const { tasks = [], plans = [], members = [] } = project
  const [plan, setPlan] = useState(task?.plan || planId || (plans.length === 1 ? plans[0].id : ''))
  const [status, setStatus] = useState(task?.status ?? 'todo')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const stale = task && !tasks.some(t => t.id === task.id && t.rev === task.rev)
  const states = taskStatuses(task)
  const readOnly = !!offline || !canManageProject(project, me) || !!stale || !states.length
  const candidates = tasks.filter(t => t.rev != null && t.id !== task?.id && (!readOnly || task?.dependencies?.includes(t.id)))
  const replacingSteps = !task && tasks.some(t => t.rev == null)
  const cancelling = status === 'cancelled' && status !== task?.status

  async function close() {
    if (dirty && !await ask({ title: '放弃未保存的修改？', action: '放弃修改', danger: true })) return
    onClose()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (readOnly || busy || (task && !dirty)) return
    const form = new FormData(event.currentTarget)
    const fields = Object.fromEntries(form)
    if (!String(fields.title).trim()) return fail('请填写任务名称')
    if (!String(fields.criteria).trim()) return fail('请填写验收标准')
    if (!plans.some(p => p.id === plan)) return fail('请选择关联目标计划')
    if (cancelling && !await ask({ title: '取消这条任务？', message: '保留任务记录，之后可恢复为待处理。',
      action: '确认取消任务', danger: true })) return
    setBusy(true)
    fail('')
    try {
      const { id } = await window.api.workRequest({
        ...fields, op: 'save_task', project: project.id, plan, status,
        ...(task && { id: task.id, rev: task.rev }),
        days: Number(fields.days), dependencies: form.getAll('dependencies'),
      }) as { id: string }
      // 保存响应有时早于状态推送。主进程已回读云端，只需补取当前快照。
      const state = useAppStore.getState()
      const saved = state.work.projects?.find(p => p.id === project.id)?.tasks?.find(t => t.id === id)
      if (id && (!saved || saved.rev === task?.rev)) {
        const snapshot = await window.api.getState().catch(() => null)
        if (snapshot && state.work === useAppStore.getState().work) useAppStore.setState({ work: snapshot.work })
      }
      onClose(plan)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      fail(/fetch failed|timeout/i.test(message)
        ? '暂时无法确认云端结果，请刷新项目核对后再试。'
        : message.replace(/^.*Error: /, ''))
    } finally {
      setBusy(false)
    }
  }

  const chat = task?.assignee && task.assignee === me && task.status !== 'cancelled' &&
    project.phase !== 'archived' && !offline && !stale && (
      <button type="button" className="task-chat" disabled={busy || dirty} title={dirty ? '请先保存修改' : undefined}
        onClick={() => { onClose(); startChat(task.id) }}>
        <MessageSquarePlus size={15} />发起任务对话
      </button>
    )

  if (task && task.rev == null) return (
    <AppDialog title="流程步骤" onClose={close}>
      <div className="ui-form">
        <strong>{task.title}</strong>
        <Phase value={task.status} />
        <p className="ui-message">{task.assignee ? person(task.assignee) : '未指派'}</p>
        {task.criteria && <p className="ui-message">{task.criteria}</p>}
        <footer>{chat}<button onClick={close}>关闭</button></footer>
      </div>
    </AppDialog>
  )

  return (
    <AppDialog title={!task ? '新建任务' : readOnly ? '任务详情' : '编辑任务'} className="task-editor" busy={busy} onClose={close}>
      <form className="ui-form" onSubmit={submit} onChange={() => { setDirty(true); fail('') }}>
        <fieldset disabled={busy}>
          <label>任务名称
            <input required readOnly={readOnly} name="title" maxLength={160} defaultValue={task?.title} placeholder="要完成什么工作？" />
          </label>
          <div className="task-fields">
            <label>关联目标计划
              <select required disabled={readOnly} name="plan" value={plan} onChange={e => setPlan(e.target.value)}>
                <option value="">选择目标计划</option>
                {plans.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </label>
            <label>负责人
              <select name="assignee" disabled={readOnly} defaultValue={task?.assignee ?? ''}>
                <option value="">未指派</option>
                {members.map(id => <option key={id} value={id} disabled={people?.some(p => p.id === id && p.disabled)}>
                  {person(id)}
                </option>)}
              </select>
            </label>
          </div>
          <div className="task-fields task-schedule">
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
            <label>工期（天）
              <input type="number" name="days" readOnly={readOnly} required min={1} max={365} defaultValue={task?.days ?? 1} />
            </label>
            <label>截止日期<input type="date" name="due" readOnly={readOnly} defaultValue={task?.due ?? ''} /></label>
          </div>
          <label>验收标准
            <textarea rows={2} name="criteria" required maxLength={1000} readOnly={readOnly}
              defaultValue={task?.criteria} placeholder="如何判断这项工作已完成？" />
          </label>
          <label>任务说明
            <textarea rows={2} name="description" required={!!task?.description} maxLength={2000} readOnly={readOnly}
              defaultValue={task?.description} placeholder={readOnly ? '暂无说明' : task?.description ? '已有的任务说明不能为空' : '可选，补充执行细节和交付要求'} />
          </label>
          {!!candidates.length && <details className="task-dependencies" open={!!task?.dependencies?.length}>
            <summary>前置任务</summary>
            {candidates.map(t => <label key={t.id}>
              <input type="checkbox" name="dependencies" value={t.id} disabled={readOnly} defaultChecked={task?.dependencies?.includes(t.id)} />
              {t.title} · {phaseName(t.status)}
            </label>)}
          </details>}
        </fieldset>
        {replacingSteps && <p className="ui-message">创建首条独立任务后，云端将以独立任务替代原有的流程步骤展示。</p>}
        {stale ? <p role="alert">任务已被修改，请保留需要的内容，关闭后重新查看。</p>
          : offline ? <p role="alert">暂时无法访问云端，请刷新项目后再试。</p>
          : error && <p role="alert">{error}</p>}
        <footer>
          {chat}
          <button type="button" onClick={close} disabled={busy}>{readOnly ? '关闭' : '取消'}</button>
          {!readOnly && <button className={cancelling ? 'ui-danger' : 'ink-btn'} disabled={busy || (!!task && !dirty)}>
            {busy ? '提交中…' : !task ? '创建任务' : cancelling ? '取消任务' : '保存更改'}
          </button>}
        </footer>
      </form>
    </AppDialog>
  )
}
