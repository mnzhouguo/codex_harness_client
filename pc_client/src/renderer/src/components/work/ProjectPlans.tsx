import { useState, type FormEvent } from 'react'
import { CalendarDays, ChevronRight, ListChecks, CircleCheck, CircleDashed, CircleDot, CirclePause, Clock3, Plus, Trash2, UserRound } from 'lucide-react'
import { planStages, type Plan, type PlanStage, type Project } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { AppDialog, ask } from '../AppDialog'

const labels = { ...planStages, paused: '已暂停' }
const icons = { todo: CircleDashed, doing: CircleDot, review: Clock3, done: CircleCheck, paused: CirclePause }
const stages = Object.keys(planStages) as PlanStage[]

export function groupPlans(plans: Plan[]) {
  const paused = plans.some(p => p.stage === 'paused')
  return stages.map(key => {
    const status = paused && key === 'review' ? 'paused' : key
    return { status, label: labels[status], Icon: icons[status], items: plans.filter(p => p.stage === status) } as const
  })
}

type Props = {
  project: Project
  board: ReturnType<typeof groupPlans>
  person: (id: string) => string
  manage: boolean
  onTasks: (id: string) => void
}
type Editor = { stage: PlanStage; plan?: Plan }

export function ProjectPlans({ project, board, person, manage, onTasks }: Props) {
  const { people, error: offline } = useAppStore(s => s.work)
  const [editor, edit] = useState<Editor>()
  const [dirty, mark] = useState(false)
  const [busy, saving] = useState(false)
  const [error, fail] = useState('')
  const [drag, setDrag] = useState<Plan>()
  const [target, highlight] = useState<PlanStage>()
  const { plans = [], members = [] } = project
  const tasksOnly = !plans.length && !!project.tasks?.length
  const writable = manage && !offline
  const plan = editor?.plan
  const stale = !!plan && !plans.some(p => p.id === plan.id && p.rev === plan.rev)
  const readOnly = !writable || stale || (!!plan && plan.rev == null)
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
      edit(undefined)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      fail(/fetch failed|timeout/i.test(message)
        ? '暂时无法确认云端结果，请刷新项目核对后再试。'
        : message.replace(/^.*Error: /, ''))
    } finally {
      saving(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (readOnly || (plan && !dirty)) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (!String(fields.title).trim()) return fail('请填写计划名称')
    void change(fields, plan)
  }

  async function remove() {
    if (plan && await ask({
      title: '删除计划？', message: '将从云端删除「' + plan.title + '」，所有成员都将无法查看。此操作无法撤销。',
      action: '确认删除', danger: true,
    })) await change({}, plan, true)
  }

  function endDrag() {
    setDrag(undefined)
    highlight(undefined)
  }

  const warning = offline ? '项目刷新失败，当前显示的可能是旧数据。请刷新项目后再操作。'
    : project.phase === 'archived' ? '项目已归档，计划仅供查看。'
    : !manage ? '仅项目管理人员可维护计划。' : ''
  return (
    <div className="plan-view" aria-busy={busy}>
      <div className="plan-tools">
        <span>{tasksOnly ? '暂无独立计划，以下为任务进度' : '已完成 ' + board[3].items.length + ' / ' + plans.length}</span>
        {warning ? <span role="status">{warning}</span> : busy ? <span role="status">正在更新云端…</span>
          : !!plans.length && <span>点击卡片编辑，拖动可调整状态</span>}
        {writable && <button className="project-btn primary" disabled={busy} onClick={() => open({ stage: 'todo' })}>
          <Plus size={16} />新建计划
        </button>}
      </div>
      {!editor && error && <p role="alert" className="project-error">{error}</p>}
      <div className="project-board">
        {board.map(({ status, label, Icon, items }) => (
          <section className="plan-lane" data-stage={status} key={status} data-target={target === status}
            onDragOver={e => {
              if (!drag || status === 'paused' || drag.stage === status) return
              e.preventDefault()
              highlight(status)
            }}
            onDragLeave={e => {
              if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) highlight(undefined)
            }}
            onDrop={e => {
              if (!drag || status === 'paused' || drag.stage === status) return
              e.preventDefault()
              endDrag()
              const { title, description, due, assignee } = drag
              void change({ title, description, due, assignee, stage: status }, drag)
            }}
          >
            <h2>
              <Icon size={16} />{label}<span>{items.length}</span>
              {writable && status !== 'paused' && (
                <button className="project-btn icon-only" title={'新建' + label + '计划'} disabled={busy}
                  onClick={() => open({ stage: status })}><Plus size={16} /></button>
              )}
            </h2>
            {!items.length && <p>暂无事项</p>}
            {items.map(item => {
              const late = item.due && status !== 'done' && item.due < today
              const movable = writable && !busy && !tasksOnly && item.rev != null
              return (
                <div className="plan-item" key={item.id}>
                  <button className="plan-card" disabled={busy || tasksOnly} draggable={movable}
                    onClick={() => status !== 'paused' && open({ plan: item, stage: status })}
                    onDragStart={e => {
                      e.dataTransfer.effectAllowed = 'move'
                      setDrag(item)
                    }}
                    onDragEnd={endDrag}
                  >
                    <strong>{item.title}</strong>
                    {item.description && <span className="plan-description">{item.description}</span>}
                    <small>
                      <span><UserRound size={13} />{item.assignee ? person(item.assignee) : '未指派'}</span>
                      {item.due && <time dateTime={item.due} data-late={!!late}>
                        <CalendarDays size={13} />{late && '逾期 '}{item.due}
                      </time>}
                    </small>
                  </button>
                  {!tasksOnly && <button className="plan-tasks" aria-label={'查看「' + item.title + '」的任务'}
                    disabled={busy} onClick={() => onTasks(item.id)}>
                    <ListChecks size={14} />关联任务 {project.tasks?.filter(t => t.plan === item.id).length ?? 0}
                    <ChevronRight size={14} />
                  </button>}
                </div>
              )
            })}
          </section>
        ))}
      </div>
      {editor && (
        <AppDialog title={!plan ? '新建计划' : readOnly ? '计划详情' : '编辑计划'} className="plan-editor" busy={busy} onClose={close}>
          <form className="ui-form" onSubmit={submit} onChange={() => { mark(true); fail('') }}>
            <fieldset disabled={busy}>
              <label>计划名称
                <input required readOnly={readOnly} name="title" maxLength={80} defaultValue={plan?.title} placeholder="要完成什么工作？" />
              </label>
              <div className="plan-stages" role="group" aria-label="计划状态">
                {stages.map(stage => {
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
              <label>计划说明
                <textarea rows={4} readOnly={readOnly} name="description" maxLength={2000} defaultValue={plan?.description}
                  placeholder="补充工作范围、交付物或验收要求" />
              </label>
            </fieldset>
            {stale ? <p role="alert">这条计划已被其他人修改或删除。请保留需要的内容，关闭后重新查看。</p>
              : warning ? <p role="status">{warning}</p>
              : plan && plan.rev == null ? <p role="status">缺少云端版本信息，请刷新项目。</p>
              : error && <p role="alert">{error}</p>}
            <footer>
              {plan && !readOnly && <button type="button" className="plan-delete" onClick={remove} disabled={busy}>
                <Trash2 size={15} />删除计划
              </button>}
              <button type="button" onClick={close} disabled={busy}>{readOnly ? '关闭' : '取消'}</button>
              {!readOnly && <button className="ink-btn" disabled={busy || (!!plan && !dirty)}>
                {busy ? '提交中…' : plan ? '保存更改' : '创建计划'}
              </button>}
            </footer>
          </form>
        </AppDialog>
      )}
    </div>
  )
}
