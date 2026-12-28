import { readProjectContext } from './ontology_mcp'
import type { WorkSnapshot } from '../../shared/models/project'

type Context = {
  project: string
  space: number
  stamp: string
  modelVersion?: number
  mappingVersion?: number
  helixVersion?: string
  plans?: { id: string; stage: string; due: string; rev: string }[]
  limited?: string[]
  requirements: { asset: string; version: number; paragraph: string; text: string }[]
  members: { id: string }[]
  assignments: { plan: string; member: string }[]
}

// The pilot is tied to one local workspace. Never forward credentials or user input.
export async function ontologyContext(
  work: WorkSnapshot,
  projectId: string,
  base: string,
  space: number,
  text: string,
) {
  if (
    space !== 1 ||
    base.replace(/\/$/, '') !== 'http://127.0.0.1:3780' ||
    !/项目|任务|知识库|专家|本体|图谱|计划|排期|进度|风险|分工|指派|责任人|成员|需求|里程碑|交付|谁负责|提前|延期|分配/.test(
      text,
    )
  )
    return
  const p = work.projects?.find((item) => item.id === projectId)
  if (
    !p ||
    p.title !== 'AI for OpenHarmony 001项目' ||
    p.phase === 'archived' ||
    work.error ||
    !work.me ||
    !(p.owner === work.me || p.members?.includes(work.me))
  )
    return
  const members = new Set([p.owner, ...(p.members ?? [])])
  const people = work.people?.filter((m) => members.has(m.id) && !m.disabled) ?? []
  const name = (id?: string) =>
    people.find((m) => m.id === id)?.fullName || people.find((m) => m.id === id)?.name
  const current = {
    source: '当前项目服务，只读。新排期和分工属于草案，尚未提交。',
    plans: p.plans?.slice(0, 40).map((a) => ({
      title: a.title,
      stage: a.stage,
      due: a.due,
      assignee: a.assignee ? name(a.assignee) || '姓名不可见' : '未指派',
    })),
    members: people.map((m) => ({ name: name(m.id), position: m.position })),
  }
  try {
    const projection: Context = await readProjectContext(
      p.id,
      work.me,
      space,
      /需求|依据|原文|风险|计划|交付|排期|任务/.test(text),
    )
    if (
      projection.project !== p.id ||
      projection.space !== space ||
      !projection.members.some((m) => m.id === work.me)
    )
      return current
    const requirements = projection.requirements
      .flatMap((r) => {
        const asset = p.assets?.find(
          (a) => a.id === r.asset && a.version === r.version && a.available !== false,
        )
        return asset
          ? [
              {
                asset: asset.id,
                source: asset.name,
                version: r.version,
                paragraph: r.paragraph,
                text: r.text.slice(0, 400),
              },
            ]
          : []
      })
      .slice(0, 20)
    const verifiedAssignments = projection.assignments.flatMap((a) => {
      const plan = p.plans?.find((t) => t.id === a.plan && t.assignee === a.member)
      return plan && name(a.member) ? [{ plan: plan.title, member: name(a.member) }] : []
    })
    return {
      ...current,
      source: '已核对的计划和分工是业务记录，只有新建议尚未提交。资料仅供引用。未加载或不可见不等于不存在。',
      queriedAt: projection.stamp,
      mappingVersion: projection.mappingVersion,
      helixVersion: projection.helixVersion,
      limited: projection.limited,
      verifiedPlans: projection.plans?.flatMap((row) => {
        const plan = p.plans?.find(
          (t) => t.id === row.id && t.stage === row.stage && (t.due || '') === row.due,
        )
        return plan
          ? [{ id: row.id, title: plan.title, stage: row.stage, due: row.due, revision: row.rev }]
          : []
      }),
      modelVersion: projection.modelVersion,
      requirementsStatus: /需求|依据|原文|风险|计划|交付|排期|任务/.test(text)
        ? requirements.length
          ? '已读取可见段落'
          : '没有可核对的可见段落'
        : '本轮未加载',
      requirements,
      verifiedAssignments,
    }
  } catch {
    return { ...current, ontology: '本体实时查询不可用，仅有当前项目资料' }
  }
}
