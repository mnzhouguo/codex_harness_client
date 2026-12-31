import { useEffect, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { taskPriority, taskStatus } from '@shared/models/project'
import { AppDialog, ask } from '../AppDialog'
import { fields, Options, TaskMenu, type Field } from './TaskFields'
import { saveTask, taskError, type TaskRow } from './taskListModel'

export type Selectable = { key: string; title: string; editable: boolean }

export function useTaskBatch<T extends Selectable>(visible: T[], busy: boolean) {
  const [keys, setKeys] = useState<string[]>([])
  const start = useRef('')
  const editable = visible.filter(r => r.editable)
  const picked = new Set(keys)
  const selected = editable.filter(r => picked.has(r.key))
  const all = selected.length > 0 && selected.length === editable.length
  const clear = () => { setKeys([]); start.current = '' }
  function toggle(row: T, range = false) {
    if (busy || !row.editable) return
    const a = editable.findIndex(r => r.key === start.current)
    const b = editable.indexOf(row)
    const rows = range && a >= 0 ? editable.slice(Math.min(a,b), Math.max(a,b) + 1) : [row]
    const next = new Set(selected.map(r => r.key))
    for (const r of rows) {
      if (picked.has(row.key)) next.delete(r.key)
      else next.add(r.key)
    }
    setKeys([...next])
    start.current = row.key
  }
  function toggleAll() {
    if (!busy) setKeys(all ? [] : editable.map(r => r.key))
  }
  return { enabled: editable.length > 0, selected, picked, all, clear, toggle, toggleAll, setKeys }
}

export type Batch<T extends Selectable = TaskRow> = ReturnType<typeof useTaskBatch<T>>

export function TaskCheck<T extends Selectable>({ batch, row, busy, kind = '任务' }: { batch: Batch<T>; row?: T; busy: boolean; kind?: string }) {
  return <input type="checkbox" className="task-check" disabled={busy}
    ref={el => { if (el) el.indeterminate = !row && !batch.all && batch.selected.length > 0 }}
    aria-label={row ? '选择' + kind + ' · ' + row.title : '全选可编辑' + kind}
    checked={row ? batch.picked.has(row.key) : batch.all}
    onClick={e => e.stopPropagation()} onChange={e => row ? batch.toggle(row, (e.nativeEvent as MouseEvent).shiftKey) : batch.toggleAll()}/>
}

export function useBatchSave<T extends Selectable>(kind: string, setKeys: (keys: string[]) => void, report: (s:string) => void) {
  const [progress, setProgress] = useState<{ index: number; total: number; title: string }>()
  const stop = useRef(false)
  const [stopping, setStopping] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  async function save(changed:T[], field:string, next:string, write:(row:T) => Promise<unknown>, cancel = false) {
    if (!changed.length) { report('所选' + kind + '已是该值'); return }
    if (!await ask({ title: '修改 ' + changed.length + ' 条' + kind + '的' + field + '？',
      message: '统一改为「' + next + '」。将逐条保存，失败项会单独提示。',
      action: cancel ? '确认取消任务' : '确认修改', danger: cancel })) return
    stop.current = false
    setStopping(false)
    const failed: string[] = []
    const reasons: string[] = []
    let processed = 0
    for (const [index, row] of changed.entries()) {
      if (!mounted.current) return
      if (stop.current) break
      setProgress({index, total:changed.length, title:row.title})
      try {
        await write(row)
      } catch (err) {
        failed.push(row.key)
        reasons.push(row.title + ' · ' + taskError(err))
      }
      processed++
    }
    setProgress(undefined)
    const remaining = changed.slice(processed)
    setKeys([...failed, ...remaining.map(row => row.key)])
    const summary = '已更新 ' + (processed - failed.length) + ' 条' + kind +
      (remaining.length ? '，' + remaining.length + ' 条未提交' : '')
    if (failed.length) throw Error(summary + '，' + failed.length + ' 条失败。' + reasons.join('。'))
    report(summary)
  }

  const dialog = progress && <AppDialog title={'批量修改' + kind} busy onClose={() => {}}>
    <div className="ui-form">
      <p className="ui-message" role="status">正在保存 {progress.index + 1} / {progress.total} · {progress.title}</p>
      <progress value={progress.index} max={progress.total} style={{ width:'100%' }}/>
      <footer><button disabled={stopping || progress.index + 1 === progress.total} onClick={() => {
        stop.current = true
        setStopping(true)
      }}>{stopping ? '正在完成当前提交' : '停止后续提交'}</button></footer>
    </div>
  </AppDialog>
  return {save,dialog}
}

type Props = {
  batch: Batch
  person: (id: string) => string
  busy: boolean
  run: (action: () => Promise<void>) => Promise<void>
  report: (message: string) => void
}

export function TaskBatch({ batch, busy, run, report, person }: Props) {
  const { selected, clear, setKeys } = batch
  const {save,dialog} = useBatchSave<TaskRow>('任务',setKeys,report)
  if (dialog) return dialog
  if (!selected.length) return null
  const first = selected[0]
  const sameProject = first && selected.every(r => r.project.id === first.project.id)
  const actions: Field[] = ['status', 'assignee', 'priority', 'due']
  if (sameProject && (first.project.plans?.length ?? 0) > 1) actions.push('plan')

  async function apply(field: Field, value: string) {
    const changed = selected.filter(r => (r.task[field] ?? '') !== value)
    const next = field === 'assignee' ? (value ? person(value) : '未指派')
      : field === 'status' ? taskStatus[value as keyof typeof taskStatus]
      : field === 'priority' ? taskPriority[value as keyof typeof taskPriority]
      : field === 'plan' ? first.project.plans?.find(p => p.id === value)?.title : value || '未设置'
    const cancel = field === 'status' && value === 'cancelled'
    await save(changed, fields[field], next ?? '', row => saveTask(row.project, { ...row.task, [field]: value || null }), cancel)
  }

  return <div className="task-batch" role="group" aria-label="批量操作">
      <TaskCheck batch={batch} busy={busy}/><strong>已选 {selected.length} 项</strong>
      {actions.map(field => <TaskMenu key={field} label={'批量修改' + fields[field]} disabled={busy}
        trigger={<>{fields[field]}<ChevronDown size={12}/></>}>
        {close => <Options field={field} row={first} batch={selected} person={person} select={value => {
          close()
          void run(() => apply(field,value))
        }}/>}
      </TaskMenu>)}
      <button aria-label="取消选择" title="取消选择 (Esc)" disabled={busy} onClick={clear}><X size={15}/></button>
  </div>
}
