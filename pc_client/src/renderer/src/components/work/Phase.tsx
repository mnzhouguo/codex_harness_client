import { taskStatus } from '@shared/models/project'

const phases: Record<string, string> = {
  ...taskStatus,
  draft: '草稿',
  archived: '已归档',
  ready: '等待执行',
  running: '执行中',
  share: '待确认共享',
  test: '测试中',
  failed: '执行失败',
  interrupted: '执行中断',
  pending: '待处理',
  paused: '等待决策',
  waiting: '等待前置工作',
  help: '需要协助',
  queued: '排队中',
}
export function phaseName(value: string) {
  return phases[value] ?? value
}

export function Phase({ value }: { value: string }) {
  return (
    <span className="phase" data-phase={value}>
      {phaseName(value)}
    </span>
  )
}
