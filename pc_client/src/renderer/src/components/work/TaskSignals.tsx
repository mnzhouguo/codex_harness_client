import { useNavigate } from 'react-router-dom'
import { Bot, GitPullRequest, LoaderCircle } from 'lucide-react'
import { useAppStore } from '../../stores/app_store'
import { notify } from '../AppDialog'
import { taskError, type TaskRow } from './taskListModel'
import { needsInput, type Execution } from './taskExecution'

export function ExecutionLink({ value }: { value: Execution }) {
  const navigate = useNavigate()
  const attention = needsInput(value.label)
  const hint = attention ? '前往处理' : value.live ? '查看执行过程' : '打开对话'
  return <button className="task-execution" data-tone={attention ? 'wait' : value.live ? 'run' : value.label === '执行失败' ? 'error' : 'quiet'}
    title={'本机 AI · ' + value.label + '，' + hint} aria-label={'AI ' + value.label + ' · ' + hint}
    onClick={async e => {
      e.stopPropagation()
      try {
        const snapshot = await window.api.selectConversation(value.id)
        useAppStore.getState().hydrate(snapshot)
        navigate('/')
      } catch (error) { notify(taskError(error),'无法打开任务对话') }
    }}>
    {value.live && !attention ? <LoaderCircle size={13} className="animate-spin"/> : <Bot size={14}/>}
    {value.label}
  </button>
}

export function TaskSignals({ row }: { row: TaskRow }) {
  return <>
    {row.waiting > 0 && !['done','cancelled'].includes(row.task.status) &&
      <span className="task-waiting" title={row.waiting + ' 条前置任务未完成或不可用'}>
        <GitPullRequest size={13}/>{row.waiting}</span>}
    {row.execution && <ExecutionLink value={row.execution}/>}
  </>
}
