import { useMemo } from 'react'
import type { Conversation } from '@shared/models/conversation'
import type { Project, Task } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'

export const taskKey = (project: string, task: string) => JSON.stringify([project, task])
export const aiStates = ['待审批', '待回答', '执行中', '下轮已排队', '等待工作目录', '执行失败', '已停止', '已有回复', '有草稿', '有记录', '未发起']
export type Execution = { id: string; label: string; live: boolean; updated: string; note: string }

export const needsInput = (label: string) => label === '待审批' || label === '待回答'
const rank = (e: Execution) => needsInput(e.label) ? 2 : Number(e.live)

export function execution(chat: Conversation, state?: string, draft = false): Execution | undefined {
  const { messages, id, updatedAt: updated } = chat
  if (!state && !messages.length && !draft) return
  let label = state || (messages.length ? '有记录' : '有草稿')
  let note = ''
  if (!state) {
    for (let i = messages.length - 1; i >= 0; i--) {
      const item = messages[i]
      if (item.kind === 'userText') break
      if (item.kind === 'status' && item.text === '已停止') { label = '已停止'; break }
      if (item.kind === 'status' && (item.phase === 'failed' || /失败|错误|超时|^HTTP [45]\d\d|^Error:/.test(item.text))) {
        label = '执行失败'
        note = item.text
        break
      }
      if (item.kind === 'assistantText' && !item.running && item.text.trim() &&
          (!item.phase || item.phase === 'final_answer')) {
        label = '已有回复'
        note = item.text
        break
      }
    }
  }
  return { id, updated, live:!!state, label, note }
}

export function useExecutions() {
  const conversations = useAppStore(s => s.conversations)
  const states = useAppStore(s => s.runStates)
  const drafts = useAppStore(s => s.drafts)
  return useMemo(() => {
    const result = new Map<string, Execution>()
    for (const chat of conversations) {
      const ref = chat.environment.project
      if (!ref?.taskId) continue
      const draft = drafts[chat.id]
      const next = execution(chat, states[chat.id], !!(draft?.text.trim() || draft?.files.length || draft?.quotes?.length))
      if (!next) continue
      const key = taskKey(ref.projectId,ref.taskId)
      const old = result.get(key)
      // 优先展示等待用户处理的回合，其次为正在运行的回合，再比较最近活动时间。
      if (!old || rank(next) > rank(old) || (rank(next) === rank(old) && next.updated > old.updated)) result.set(key,next)
    }
    return result
  }, [conversations,states,drafts])
}

export function pendingDependencies(project: Project, task: Task) {
  const deps = task.dependencies ?? []
  return deps.filter(id => project.tasks?.find(t => t.id === id)?.status !== 'done')
}

export function taskBrief(project: Project, task: Task) {
  const plan = project.plans?.find(p => p.id === task.plan)
  const pending = pendingDependencies(project,task)
  return [
    '请协助我完成「' + task.title + '」。',
    plan && '目标计划为「' + plan.title + '」。',
    task.description,
    task.criteria && '请逐项核对以下验收标准。\n' + task.criteria,
    pending.length ? '请先检查未完成的前置任务，说明依赖影响和需要我确认的事项。' : '',
    '完成后列出交付物、验证结果和仍待确认的事项，保留任务状态供我验收。',
  ].filter(Boolean).join('\n\n')
}
