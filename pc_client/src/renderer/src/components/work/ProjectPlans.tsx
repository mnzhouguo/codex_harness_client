import { useState, type FormEvent } from 'react'
import {
  CalendarDays, ChevronRight, CircleCheck, CircleDashed, CircleDot, CirclePause, Clock3,
  Columns3, List, ListChecks, LoaderCircle, Plus, Search, Trash2, X,
} from 'lucide-react'
import { Assignee, ProjectToolbar, useDueSort } from './ProjectListTools'
import { projectPlans } from './ProjectDetails'
import { planStages, type Plan, type PlanStage, type Project } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { AppDialog, ask, notify } from '../AppDialog'

const labels = { ...planStages, paused: '已暂停' }
const icons = { todo: CircleDashed, doing: CircleDot, review: Clock3, done: CircleCheck, paused: CirclePause }
const stages = Object.keys(planStages) as PlanStage[]

function taskProgress(tasks: Project['tasks']) {
  const progress = new Map<string, { total: number; done: number; cancelled: number }>()
  for (const task of tasks ?? []) {
    if (!task.plan) continue
    const count = progress.get(task.plan) ?? { total: 0, done: 0, cancelled: 0 }
    if (task.status === 'cancelled') count.cancelled++
    else count.total++
    if (task.status === 'done') count.done++
    progress.set(task.plan, count)
  }
  return progress
}

type Props = {
  initialId?: string
  onReturn?: () => void
  project: Project
  list: boolean
  setList: (list: boolean) => void
  person: (id: string) => string
  manage: boolean
  onTasks: (id: string) => void
}
type Editor = { stage: Plan['stage']; plan?: Plan }

export function ProjectPlans({ initialId, onReturn, project, list, setList, person, manage, onTasks }: Props) {
  const [scope, setScope] = useState('')
  const [query, search] = useState('')
  const { heading, compare } = useDueSort()
  const { me, people, error: offline } = useAppStore(s => s.work)
  const [editor, edit] = useState<Editor | undefined>(() => {
    const plan = project.plans?.find(p => p.id === initialId)
    return plan && { stage: plan.stage, plan }
  })
  const [dirty, mark] = useState(false)
  const [busy, saving] = useState(false)
  const [error, fail] = useState('')
  const [drag, setDrag] = useState<Plan>()
  const [target, highlight] = useState<PlanStage>()
  const [moving, setMoving] = useState<Plan>()
  const { plans = [], members = [] } = project
  const tasksOnly = !plans.length && !!project.tasks?.length
  const writable = manage && !offline
  const plan = editor?.plan
  const stale = !!plan && !plans.some(p => p.id === plan.id && p.rev === plan.rev)
  const readOnly = !writable || stale || plan?.stage === 'paused' || (!!plan && plan.rev == null)
  const today = new Date().toLocaleDateString('sv-SE')

  function open(value: Editor) {
    fail('')
    mark(false)
    edit(value)
  }

  async function close() {
    if (dirty && !await ask({ title: '放弃未保存的修改？', action: '放弃修改', danger: true })) return
    fail('')
    edit(undefined)
    onReturn?.()
  }

  async function change(fields: Record<string, unknown>, original?: Plan, remove = false) {
    if (!writable || busy) return
    saving(true)
    fail('')
    try {
      await window.api.workRequest({
        ...fields, op: remove ? 'delete_plan' : 'save_plan', project: project.id,
        ...(original && { id: original.id, rev: original.rev }),
      })
      if (original && !editor) {
        // 拖放后主进程已经回读云端，若推送稍晚则先取快照，避免卡片跳回原列。
        const { work } = useAppStore.getState()
        const current = work.projects?.find(p => p.id === project.id)?.plans?.find(p => p.id === original.id)
        if (current?.rev === original.rev) {
          const snapshot = await window.api.getState().catch(() => null)
          if (snapshot && work === useAppStore.getState().work) useAppStore.setState({ work: snapshot.work })
        }
      }
      if (!original) resetFilters()
      edit(undefined)
      onReturn?.()
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      const reason = /fetch failed|timeout/i.test(message)
        ? '暂时无法确认云端结果，请刷新项目核对后再试。'
        : message.replace(/^.*Error: /, '')
      if (editor) fail(reason)
      else notify(reason, '目标计划状态更新失败')
    } finally {
      setMoving(undefined)
      saving(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (readOnly || (plan && !dirty)) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (!String(fields.title).trim()) return fail('请填写目标计划名称')
    void change(fields, plan)
  }

  async function remove() {
    if (plan && await ask({
      title: '删除目标计划？', message: '将从云端删除「' + plan.title + '」，所有成员都将无法查看。此操作无法撤销。',
      action: '确认删除', danger: true,
    })) await change({}, plan, true)
  }

  function endDrag() {
    setDrag(undefined)
    highlight(undefined)
  }

  const source = projectPlans(project)
  const columns: Plan['stage'][] = [...stages]
  if (source.some(p => p.stage === 'paused')) {
    if (!source.some(p => p.stage === 'review')) columns.splice(2, 1, 'paused')
    else columns.push('paused')
  }
  const progress = taskProgress(project.tasks)
  const term = query.trim().toLowerCase()
  const preview = moving && source.some(p => p.id === moving.id && p.rev === moving.rev)
    ? [moving, ...source.filter(p => p.id !== moving.id)] : source
  const rows = preview.map(item => ({
    item,
    name: item.assignee ? person(item.assignee) : '未指派',
    late: !!item.due && item.stage !== 'done' && item.due < today,
  })).filter(({ item, name }) => !term ||
    [item.title, name, item.description, labels[item.stage]].some(text => text?.toLowerCase().includes(term)))
  const kind = tasksOnly ? '任务' : '目标计划'
  const groups = {
    ['全部' + kind]: rows,
    我负责的: rows.filter(({ item }) => !!me && item.assignee === me),
    已逾期: rows.filter(row => row.late),
  }
  const active = scope in groups ? scope : '全部' + kind
  const shown = groups[active]
  if (list && compare) shown.sort((a, b) => compare(a.item.due, b.item.due))

  function resetFilters() {
    setScope('')
    search('')
  }

  function renderItem({ item, name, late }: typeof rows[number]) {
    const { id, title, description, due, stage, assignee } = item
    const disabled = busy || tasksOnly
    const movable = writable && !disabled && item.rev != null && stage !== 'paused'
    const view = () => open({ plan: item, stage })
    const owner = <Assignee name={name} assigned={!!assignee} mine={assignee === me} />
    const date = due && (
      <time dateTime={due} data-late={late} title={(late ? '已逾期，截止于 ' : '截止于 ') + due}>
        {!list && <CalendarDays size={13} />}
        {late && <span className="sr-only">逾期 </span>}
        {due}
      </time>
    )
    const { done = 0, total = 0, cancelled = 0 } = progress.get(id) ?? {}
    const detail = '已完成 ' + done + ' / ' + total + (cancelled ? '，另有 ' + cancelled + ' 个已取消' : '')
    const tasks = !tasksOnly && (
      <button className="plan-tasks" aria-label={'查看「' + title + '」的任务'} aria-description={detail}
        title={total || cancelled ? detail : '查看关联任务'} disabled={busy}
        onClick={e => { e.stopPropagation(); onTasks(id) }}>
        {!list && <ListChecks size={15} />}
        {total ? <>
          {!list && '任务'}
          <span className="activity-meter" aria-hidden="true"><i style={{ width: (100 * done / total) + '%' }} /></span>
          <span>{done} / {total}</span>
        </> : cancelled ? '任务已取消' : '关联任务 0'}
        {moving?.id === id ? <LoaderCircle size={14} className="animate-spin" /> : <ChevronRight size={14} />}
      </button>
    )
    if (list) return (
      <tr key={id} onClick={disabled ? undefined : view} aria-disabled={disabled}>
        <th scope="row">
          <button title={title} disabled={disabled}><span>{title}</span></button>
          {description && <small title={description}>{description}</small>}
        </th>
        <td>{owner}</td>
        <td><span className="phase" data-phase={stage}>{labels[stage]}</span></td>
        <td className="task-date">{date || '—'}</td>
        {!tasksOnly && <td>{tasks}</td>}
      </tr>
    )
    return (
      <div className="plan-item" key={id} data-dragging={drag?.id === id}>
        <button className="plan-card" disabled={disabled} draggable={movable} onClick={view}
          onDragStart={e => {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', title)
            setDrag(item)
          }}
          onDragEnd={endDrag}>
          <strong title={title}>{title}</strong>
          {description && <span className="plan-description">{description}</span>}
          <small>{owner}{date}</small>
        </button>
        {tasks}
      </div>
    )
  }

  const warning = offline ? '项目刷新失败，当前显示的可能是旧数据。请刷新项目后再操作。'
    : project.phase === 'archived' ? '项目已归档，目标计划仅供查看。'
    : !manage ? '仅项目管理人员可维护目标计划。' : ''
  const empty = !source.length
  return (
    <section className="project-tasks plan-view" aria-label="目标计划管理" aria-busy={busy}>
      <h2 className="sr-only">目标计划</h2>
      <ProjectToolbar kind={kind} groups={groups} scope={active} setScope={setScope} query={query} search={search}>
        <div role="group" aria-label="目标计划视图" className="task-scopes plan-switch">
          <button aria-pressed={!list} title="看板视图" onClick={() => setList(false)}><Columns3 size={15} />看板</button>
          <button aria-pressed={list} title="列表视图" onClick={() => setList(true)}><List size={16} />列表</button>
        </div>
        {writable && <button className="project-btn primary" disabled={busy} onClick={() => open({ stage: 'todo' })}>
          <Plus size={16} />新建目标计划
        </button>}
      </ProjectToolbar>
      {warning && <p role="status">{warning}</p>}
      {moving && <span className="sr-only" role="status">正在更新「{moving.title}」</span>}
      {tasksOnly && <p>暂无独立目标计划，以下为任务进度。</p>}
      {list && !!shown.length && (
        <div className="task-grid plan-list">
          <table aria-label={kind + '列表'}>
            <colgroup>
              <col /><col className="task-owner" /><col className="task-state" /><col className="task-date" />
              {!tasksOnly && <col className="plan-progress" />}
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{tasksOnly ? '任务名称' : '目标计划名称'}</th>
                <th scope="col">负责人</th>
                <th scope="col">状态</th>
                {heading}
                {!tasksOnly && <th scope="col">任务进度</th>}
              </tr>
            </thead>
            <tbody>{shown.map(renderItem)}</tbody>
          </table>
        </div>
      )}
      {!list && (!!shown.length || empty) && (
        <div className="project-board">
          {columns.map(status => {
            const Icon = icons[status]
            const items = shown.filter(row => row.item.stage === status)
            const add = writable && status !== 'paused'
            return (
              <section className="plan-lane" data-stage={status} key={status} data-target={target === status}
                onDragOver={e => {
                  if (!drag || status === 'paused' || drag.stage === status) return
                  e.preventDefault()
                  highlight(status)
                }}
                onDragLeave={e => {
                  if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
                  highlight(previous => previous === status ? undefined : previous)
                }}
                onDrop={e => {
                  if (!drag || !writable || busy || status === 'paused' || drag.stage === status) return
                  e.preventDefault()
                  endDrag()
                  setMoving({ ...drag, stage: status })
                  const { title, description, due, assignee } = drag
                  void change({ title, description, due, assignee, stage: status }, drag)
                }}>
                <div className="plan-stack">
                  <h2>
                    <Icon size={16} />{labels[status]}<span>{items.length}</span>
                    {add && <button className="project-btn icon-only" title={'新建' + labels[status] + '目标计划'} disabled={busy}
                      onClick={() => open({ stage: status })}><Plus size={16} /></button>}
                  </h2>
                  {items.map(renderItem)}
                </div>
              </section>
            )
          })}
        </div>
      )}
      {!shown.length && <div className="project-empty" role="status">
        <span>{empty ? <Columns3 size={24} /> : <Search size={22} />}</span>
        <strong>{empty ? '暂无目标计划' : '没有符合条件的' + kind}</strong>
        {empty && writable && <p>新建目标计划，安排负责人和截止日期，再关联具体任务。</p>}
        {!empty && <button className="project-btn" onClick={resetFilters}><X size={14} />清除筛选</button>}
      </div>}
      {editor && (
        <AppDialog title={!plan ? '新建目标计划' : readOnly ? '目标计划详情' : '编辑目标计划'} className="plan-editor" busy={busy} onClose={close}>
          <form className="ui-form" onSubmit={submit} onChange={() => { mark(true); fail('') }}>
            <fieldset disabled={busy}>
              <label>目标计划名称
                <input required readOnly={readOnly} name="title" maxLength={80} defaultValue={plan?.title} placeholder="要完成什么工作？" />
              </label>
              <div className="plan-stages" role="group" aria-label="目标计划状态">
                {(editor.stage === 'paused' ? columns : stages).map(stage => {
                  const Icon = icons[stage]
                  return <label key={stage} data-stage={stage}>
                    <input type="radio" disabled={readOnly} name="stage" value={stage} defaultChecked={editor.stage === stage} />
                    <Icon size={15} />{labels[stage]}
                  </label>
                })}
              </div>
              <div className="plan-fields">
                <label>负责人
                  <select disabled={readOnly} name="assignee" defaultValue={plan?.assignee ?? ''}>
                    <option value="">未指派</option>
                    {members.map(id => <option key={id} value={id} disabled={people?.some(p => p.id === id && p.disabled)}>
                      {person(id)}
                    </option>)}
                  </select>
                </label>
                <label>截止日期<input type="date" readOnly={readOnly} name="due" defaultValue={plan?.due ?? ''} /></label>
              </div>
              <label>目标计划说明
                <textarea rows={4} readOnly={readOnly} name="description" maxLength={2000} defaultValue={plan?.description}
                  placeholder="补充工作范围、交付物或验收要求" />
              </label>
            </fieldset>
            {stale ? <p role="alert">这条目标计划已被其他人修改或删除。请保留需要的内容，关闭后重新查看。</p>
              : warning ? <p role="status">{warning}</p>
              : plan && plan.rev == null ? <p role="status">缺少云端版本信息，请刷新项目。</p>
              : error ? <p role="alert">{error}</p>
              : plan && progress.has(plan.id) && <p>此目标计划已关联任务。如需删除，请先将任务移至其他目标计划。</p>}
            <footer>
              {plan && !readOnly && !progress.has(plan.id) && <button type="button" className="plan-delete" onClick={remove} disabled={busy}>
                <Trash2 size={15} />删除目标计划
              </button>}
              <button type="button" onClick={close} disabled={busy}>{readOnly ? '关闭' : '取消'}</button>
              {!readOnly && <button className="ink-btn" disabled={busy || (!!plan && !dirty)}>
                {busy ? '提交中…' : plan ? '保存更改' : '创建目标计划'}
              </button>}
            </footer>
          </form>
        </AppDialog>
      )}
    </section>
  )
}
