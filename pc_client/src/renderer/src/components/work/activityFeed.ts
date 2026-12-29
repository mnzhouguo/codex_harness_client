import type { Project } from '@shared/models/project'

type Event = NonNullable<Project['events']>[number]

type Entry = {
  key: string
  kind: 'project' | 'team' | 'delivery' | 'plan' | 'file' | 'attention'
  actor?: string
  action: string
  note?: string
  time: number
  day: string
  count?: number
  members?: string[]
}

const dateKey = (time: number) => new Date(time).toLocaleDateString('sv-SE')

function describe({ op, detail: d }: Event, project: Project): Pick<Entry, 'action' | 'note' | 'kind' | 'members'> | undefined {
  switch (op) {
    case 'create': return { kind: 'project', action: '创建项目' }
    case 'archive': return { kind: 'project', action: '归档了项目' }
    case 'restore': return { kind: 'project', action: '恢复了项目' }
    case 'configure': return { kind: 'project', action: '更新了执行流程' }
    case 'authorize': return { kind: 'project', action: '批准项目执行' }
    case 'member_add':
    case 'member_remove':
      if (d?.member) return { kind: 'team', action: op === 'member_add' ? '添加了成员' : '移除了成员', members: [d.member] }
      return
    case 'members':
      if (Array.isArray(d?.members) && d.members.length) return { kind: 'team', action: '更新了成员名单', members: d.members }
      return
    case 'capabilities':
      if (typeof d?.enabled === 'boolean')
        return { kind: 'team', action: d.enabled ? '更新了 AI 能力授权' : '停用了 AI 能力' }
      return
    case 'claim': return { kind: 'project', action: '开始执行项目' }
    case 'finish':
      if (d?.phase === 'failed') return { kind: 'attention', action: '执行失败', note: d.report }
      return { kind: 'delivery', action: '完成了本次执行', note: d?.report }
    case 'upload':
      return { kind: 'file', action: d?.kind === 'evidence' ? '上传了验收材料' : '提交了交付文件',
        note: project.files?.find(file => file.id === d?.id)?.filename }
    case 'verify': {
      const results = Array.isArray(d?.results) ? d.results : []
      const counts = [['pass', '通过'], ['fail', '未通过'], ['missing', '待补充']]
        .map(([key, label]) => {
          const n = results.filter(value => value === key).length
          return n ? label + ' ' + n + ' 项' : ''
        }).filter(Boolean)
      return { kind: results.some(r => r === 'fail' || r === 'missing') ? 'attention' : 'delivery',
        action: '提交了验证结果', note: [counts.join(' · '), d?.report].filter(Boolean).join('\n') }
    }
    case 'accept': return { kind: 'delivery', action: '验收通过' }
    case 'return': return { kind: 'attention', action: '退回整改', note: d?.reason }
  }
}

// 动态仅使用团队服务能确认的时间和内容。目标计划只有最后一次更新时间，任务快照没有操作时间。
export function projectActivity(project: Project) {
  const entries: Entry[] = []
  const events = [...(project.events ?? [])].sort((a, b) => b.created - a.created || b.rev - a.rev)
  for (const event of events) {
    const item = describe(event, project)
    if (!item || !event.created || !Number.isFinite(new Date(event.created).getTime())) continue
    const day = dateKey(event.created)
    const last = entries.at(-1)
    if (item.kind === 'team' && last?.action === item.action && last.actor === event.actor && last.day === day) {
      if (last.members && item.members) last.members = [...new Set([...last.members, ...item.members])]
      else last.count = (last.count ?? 1) + 1
      continue
    }
    entries.push({ ...item, key: 'event-' + event.rev, time: event.created, day, actor: event.actor })
  }
  for (const plan of project.plans ?? []) {
    if (!plan.updated || !Number.isFinite(new Date(plan.updated).getTime())) continue
    entries.push({ key: 'plan-' + plan.id, time: plan.updated, day: dateKey(plan.updated), kind: 'plan',
      action: plan.rev === 0 ? '新建目标计划' : '更新目标计划', note: plan.title })
  }
  return entries.sort((a, b) => b.time - a.time)
}
