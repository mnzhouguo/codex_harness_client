const phases: Record<string, string> = {
  draft: '草稿',
  archived: '已归档',
  ready: '等待执行',
  running: '执行中',
  share: '待确认共享',
  test: '测试中',
  review: '待验收',
  failed: '执行失败',
  interrupted: '执行中断',
  pending: '待处理',
  paused: '等待决策',
  done: '已完成',
  waiting: '等待前置工作',
  todo: '待处理',
  doing: '执行中',
  help: '需要协助',
  queued: '排队中',
}
export function Phase({ value }: { value: string }) {
  return (
    <span className="phase" data-phase={value}>
      {phases[value] ?? value}
    </span>
  )
}
