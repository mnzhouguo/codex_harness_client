import { useRef, useState, type FormEvent } from 'react'
import { ChevronDown, ChevronUp, Pencil, Trash2, X, Zap } from 'lucide-react'
import { canManageProject, type Plan, type Project } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { ask } from '../AppDialog'
import { TaskState } from './TaskFields'
import { useTaskFormGuard } from './TaskEditor'
import { TaskPanel } from './TaskPanel'
import { TeamDiscussion } from './TeamDiscussion'
import { ExecutionLink } from './TaskSignals'
import { taskError } from './taskListModel'
import { taskKey, type Execution } from './taskExecution'
import { PlanField, PlanStage, type PlanTools } from './PlanFields'
import { columnKeys, savePlan, type PlanRow } from './planModel'

export type PlanEditor = { plan?:Plan; stage:Plan['stage']; quick?:boolean }
export type ShowTasks = (plan:string,task?:string) => void

export function PlanForm({ project, person, editor, onClose, saved }: {
  project:Project
  person:(id:string) => string
  editor:PlanEditor
  onClose:()=>void
  saved:(id?:string,repeat?:boolean) => void
}) {
  const {me,people,error:offline} = useAppStore(s => s.work)
  const {plan,stage,quick} = editor
  const [dirty, mark] = useState(false)
  const [busy, lock] = useState(false)
  const [error, fail] = useState('')
  const again = useRef<HTMLButtonElement>(null)
  const {form,close} = useTaskFormGuard(dirty,busy,onClose,!quick)
  const stale = plan && !project.plans?.some(p => p.id === plan.id && p.rev === plan.rev)
  const readonly = !!offline || !canManageProject(project,me) || stale ||
    !!plan && (plan.stage === 'paused' || !Number.isSafeInteger(plan.rev))
  const linked = plan && project.tasks?.some(t => t.plan === plan.id)
  const members = project.members ?? []
  const owner = plan?.assignee
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (readonly || busy || (plan && !dirty)) return
    const fields = Object.fromEntries(new FormData(e.currentTarget)) as Partial<Plan>
    if (!fields.title?.trim()) return fail('请填写目标计划名称')
    if (fields.assignee && (!members.includes(fields.assignee) || people?.some(p => p.id === fields.assignee && p.disabled)))
      return fail('原负责人已不可用，请重新选择负责人')
    const repeat = !!quick && (e.nativeEvent as SubmitEvent).submitter === again.current
    lock(true)
    fail('')
    try {
      const id = await savePlan(project,{...fields,description:fields.description ?? ''},plan)
      if (repeat) {
        const input = form.current?.querySelector('input[name=title]') as HTMLInputElement | null
        if (input) { input.value = ''; requestAnimationFrame(() => input.focus()) }
        mark(false)
      }
      saved(id,repeat)
    } catch (err) { fail(taskError(err)) }
    finally { lock(false) }
  }
  async function remove() {
    if (readonly || !plan || linked || busy || !await ask({
      title:'删除目标计划？',message:'将从云端删除「' + plan.title + '」，所有成员都将无法查看。此操作无法撤销。',
      action:'确认删除',danger:true,
    })) return
    lock(true)
    try { await savePlan(project,{},plan,true); saved() }
    catch (err) { fail(taskError(err)) }
    finally { lock(false) }
  }
  const heading = quick ? '快捷创建目标计划' : plan ? '编辑目标计划' : '新建目标计划'
  const warning = stale ? '这条目标计划已被其他人修改或删除。请保留需要的内容，关闭后重新查看。'
    : readonly ? '当前计划已无法编辑，请检查网络和项目权限。' : error
  const title = <input autoFocus required name="title" aria-label="目标计划名称" maxLength={80} readOnly={!!readonly}
    defaultValue={plan?.title} placeholder="目标计划名称"/>
  const assignee = <select name="assignee" aria-label="负责人" defaultValue={owner ?? ''} disabled={!!readonly}>
    <option value="">未指派</option>
    {owner && !members.includes(owner) && <option value={owner}>{person(owner)}（已退出）</option>}
    {members.map(id => <option key={id} value={id} disabled={id !== owner && people?.some(p => p.id === id && p.disabled)}>
      {person(id)}</option>)}
  </select>
  const due = <input type="date" aria-label="截止日期" name="due" readOnly={!!readonly} defaultValue={plan?.due ?? ''}/>
  const dismiss = <button type="button" aria-label="关闭" onClick={close} disabled={busy}><X size={16}/></button>
  const change = () => {mark(true); fail('')}
  if (quick) return <form ref={form} className="task-quick" aria-label={heading} onChange={change} onSubmit={submit}
    onKeyDown={e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
        e.preventDefault()
        if (!busy) form.current?.requestSubmit(again.current!)
      }
    }}>
    <fieldset disabled={busy || !!readonly}><div>
      <Zap size={15}/>{title}{assignee}{due}<input type="hidden" name="stage" value={stage}/>
      <div className="task-quick-submit">
        <button className="project-btn primary">创建</button>
        <button className="project-btn" ref={again} title="Ctrl + Enter">创建并继续</button>
      </div>
    </div></fieldset>
    {dismiss}
    {warning && <span role="alert">{warning}</span>}
  </form>
  return <TaskPanel kind="目标计划" editing onClose={close}>
    <form ref={form} aria-label={heading} className="ui-form task-editor plan-editor" onSubmit={submit} onChange={change}>
      <header className="task-panel-head"><strong>{heading}</strong>{dismiss}</header>
      <div className="task-panel-content">
        <fieldset disabled={busy}>
          <label>目标计划名称{title}</label>
          <div className="plan-stages" role="group" aria-label="目标计划状态">
            {columnKeys.map(s => <label key={s}>
              <input type="radio" name="stage" value={s} defaultChecked={stage === s} disabled={!!readonly}/>
              <PlanStage stage={s}/>
            </label>)}
          </div>
          <div className="task-fields"><label>负责人{assignee}</label><label>截止日期{due}</label></div>
          <label>目标计划说明<textarea rows={6} name="description" maxLength={2000} readOnly={!!readonly}
            defaultValue={plan?.description} placeholder="补充工作范围、交付物或验收要求"/></label>
          {linked && <small>此计划已关联任务。如需删除，请先将任务移至其他计划。</small>}
        </fieldset>
      </div>
      {warning && <p role="alert">{warning}</p>}
      <footer className="task-panel-foot">
        {plan && !readonly && !linked && <button className="plan-delete" type="button" disabled={busy} onClick={remove}>
          <Trash2 size={14}/>删除目标计划</button>}
        <button type="button" className="project-btn" disabled={busy} onClick={close}>取消</button>
        {!readonly && <button className="project-btn primary" disabled={busy || (!!plan && !dirty)}>
          {busy ? '提交中…' : plan ? '保存更改' : '创建目标计划'}</button>}
      </footer>
    </form>
  </TaskPanel>
}

export function PlanDetails({ row, tools, visible, open, close, edit, onTasks, ai }: {
  row:PlanRow; tools:PlanTools; visible:PlanRow[]
  open:(r:PlanRow)=>void; close:()=>void; edit:()=>void; onTasks:ShowTasks; ai:Map<string,Execution>
}) {
  const {plan, tasks, total, done} = row
  const [discussion, discuss] = useState(false)
  const index = visible.findIndex(r => r.key === row.key)
  return <TaskPanel kind="目标计划" editing={false} onClose={close}>
    <header className="task-panel-head">
      <strong>目标计划详情</strong>
      <button title="上一条" disabled={index <= 0} onClick={() => open(visible[index-1])}><ChevronUp size={16}/></button>
      <button title="下一条" disabled={index < 0 || index === visible.length-1} onClick={() => open(visible[index+1])}><ChevronDown size={16}/></button>
      <button aria-label="关闭" onClick={close}><X size={17}/></button>
    </header>
    <nav className="task-panel-tabs" aria-label="目标计划详情视图">
      <button aria-pressed={!discussion} onClick={() => discuss(false)}>计划信息</button>
      <button aria-pressed={discussion} onClick={() => discuss(true)}>团队讨论</button>
    </nav>
    <div className="task-panel-content" key={String(discussion)}>
      <h2>{plan.title}</h2>
      {discussion ? <TeamDiscussion project={tools.project} topic={{kind:'plan',id:plan.id,title:plan.title}} person={tools.person}/> : <>
        <div className="task-meta">
          <PlanField field="status" row={row} tools={tools}/>
          {row.editable && <button onClick={edit} disabled={tools.busy}><Pencil size={14}/>编辑目标计划</button>}
        </div>
        <dl>
          <dt>负责人</dt><dd><PlanField field="owner" row={row} tools={tools}/></dd>
          <dt>截止日期</dt><dd><PlanField field="due" row={row} tools={tools}/></dd>
          {!!plan.updated && <><dt>更新于</dt><dd>{new Date(plan.updated).toLocaleString('zh-CN')}</dd></>}
        </dl>
        {plan.rev == null && <small>缺少云端版本信息，当前仅供查看。</small>}
        <h3>计划说明</h3><p>{plan.description || '暂无说明'}</p>
        <h3>关联任务 <small>已完成 {done} / {total}</small></h3>
        {!!(tasks.length - total) && <small>另有 {tasks.length-total} 项已取消，不计入进度。</small>}
        {!tasks.length && <p>暂无关联任务</p>}
        {tasks.map(t => {
          const run = ai.get(taskKey(tools.project.id,t.id))
          return <div key={t.id} className="plan-related">
            <button className="task-dep" onClick={() => onTasks(plan.id,t.id)}><span>{t.title}</span><TaskState value={t.status}/></button>
            {run && <ExecutionLink value={run}/>}
          </div>
        })}
      </>}
    </div>
    {!discussion && <footer className="task-panel-foot">
      <button className="project-btn primary task-start" onClick={() => onTasks(plan.id)}>查看关联任务</button>
    </footer>}
  </TaskPanel>
}
