import { expect, it, vi } from 'vitest'
import { manualSkills, projectSkills, skillLabel } from '../src/shared/models/project_skills'
import { prepareSkills } from '../src/main/conversation/skills'
import type { ProjectService } from '../src/main/project/project_service'
import type { Conversation } from '../src/shared/models/conversation'
import type { WorkSnapshot } from '../src/shared/models/project'

function fixture() {
  const shared = { name: '周报', description: '每周总结', ready: true }
  const work: WorkSnapshot = {
    skillProtocol: 1, agents: [{ id: 'pm', role: '经理', skillIds: ['report', 'other'] }],
    catalog: { skills: {
      report: shared, other: { ...shared, name: '其他项目' },
      private: { ...shared, name: '工期', owner: 'pm' },
      empty: { ...shared, ready: false }, dev: { ...shared, name: '代码审查' },
      wrong: { ...shared, owner: 'developer' },
    }, connectors: {} },
  }
  const chat = { environment: { expertEmployeeId: 'pm',
    project: { expertIds: ['pm'], skillIds: ['report', 'private', 'empty', 'dev', 'wrong'] },
  } } as Conversation
  const chatResources = vi.fn(async (_chat: Conversation, ids: string[]) => ({
    systemPrompt: '交付经理', skills: ids.map(id => ({ id, name: id, content: '专用正文' })),
  }))
  return { chat, work, chatResources, projects: { chatResources } as unknown as ProjectService }
}

it('intersects the expert links with granted skills and keeps private skills scoped to their owner', () => {
  const { chat, work } = fixture()
  const list = () => projectSkills(work, chat.environment).map(s => s.id)
  expect(list()).toEqual(['report', 'private'])
  chat.environment.expertEmployeeId = 'revoked'
  expect(list()).toEqual([])
  chat.environment.expertEmployeeId = undefined
  expect(list()).toEqual(['report', 'dev'])
  work.error = '网络错误'
  expect(list()).toEqual([])
})

it('loads manual references once, rejects stale references and never exposes skill bodies in discovery', async () => {
  const { chat, work, projects, chatResources } = fixture()
  const turn = await prepareSkills(projects, undefined, chat, work, '/技能「工期」 /技能「周报」 /技能「工期」')
  expect(turn.selected).toEqual(['工期', '周报'])
  expect(turn.manual.map(s => s.content)).toEqual(['专用正文', '专用正文'])
  expect(turn.instructions).not.toMatch(/专用正文|其他项目|代码审查/)
  expect(turn.systemPrompt).toBe('交付经理')
  expect(chatResources).toHaveBeenCalledWith(chat, ['private', 'report'])
  await expect(prepareSkills(projects, undefined, chat, work, '/技能「代码审查」')).rejects.toThrow('不可用')
  expect(chatResources).toHaveBeenCalledTimes(1)
})

it('only fetches an automatic skill when invoked and rechecks every invocation', async () => {
  const { chat, work, projects, chatResources } = fixture()
  const turn = await prepareSkills(projects, undefined, chat, work, '帮我估算工期')
  expect(chatResources).toHaveBeenCalledWith(chat, [])
  await expect(turn.load({ id: 'other' })).rejects.toThrow('授权')
  expect(chatResources).toHaveBeenCalledTimes(1)
  expect(await turn.load({ id: 'private' })).toMatchObject({ content: '专用正文' })
  chatResources.mockRejectedValueOnce(Error('已撤权'))
  await expect(turn.load({ id: 'private' })).rejects.toThrow('已撤权')
  chat.environment.project!.skillIds = []
  const next = await prepareSkills(projects, undefined, chat, work, '继续')
  expect(next.key).not.toBe(turn.key)
  expect(next.instructions).toBe('')
})

it('distinguishes same-name skills and never guesses ambiguous manual references', () => {
  const skills = ['a', 'b'].map(id => ({ id, name: '评审', description: '' }))
  const labels = skills.map(s => skillLabel(s, skills))
  expect(labels[0]).not.toBe(labels[1])
  expect(manualSkills('/技能「' + labels[1] + '」', skills)).toEqual([skills[1]])
  expect(() => manualSkills('/技能「评审」', skills)).toThrow('不可用')
})
