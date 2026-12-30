import type { ConversationEnvironment } from './conversation'
import type { LocalWorkspace } from './local_workspace'
import type { WorkSnapshot } from './project'

export type ProjectSkill = {
  id: string
  name: string
  description: string
  revision?: number | string
  local?: boolean
  owner?: string
}

export function projectSkills(work: WorkSnapshot, env: ConversationEnvironment, local?: LocalWorkspace): ProjectSkill[] {
  const context = env.project
  if (!context || work.error) return []
  const selected = env.expertEmployeeId
  const agent = selected && context.expertIds.includes(selected) && work.agents?.find(a => a.id === selected)
  if (selected && !agent) return []
  const skills: ProjectSkill[] = []
  if (work.skillProtocol === 1) {
    for (const id of context.skillIds) {
      const skill = work.catalog?.skills[id]
      if (!skill?.ready) continue
      if (skill.owner ? skill.owner !== selected : agent && !agent.skillIds?.includes(id)) continue
      skills.push({ ...skill, id })
    }
  }
  for (const item of local?.items ?? []) {
    if (item.kind === 'skills' && item.enabled)
      skills.push({ id: 'local:' + item.name, local: true, name: item.name, description: '本机项目技能', revision: item.revision })
  }
  return skills
}

export function skillLabel(skill: ProjectSkill, skills: ProjectSkill[]) {
  const name = skill.name.replaceAll('」', '﹂')
  const duplicate = skills.some(s => s.id !== skill.id && !s.local && s.name.replaceAll('」', '﹂') === name)
  return duplicate && !skill.local ? name + ' · ' + skill.id.slice(0, 8) : name
}

export function manualSkills(text: string, skills: ProjectSkill[]) {
  const selected = new Set<ProjectSkill>()
  for (const [, kind, label] of text.matchAll(/\/(本地技能|技能)「([^」]+)」/g)) {
    const found = skills.filter(s => !!s.local === (kind === '本地技能') && skillLabel(s, skills) === label)
    if (found.length !== 1) throw Error('所选技能不可用，请删除引用并输入 / 重新选择')
    selected.add(found[0])
  }
  return [...selected]
}
