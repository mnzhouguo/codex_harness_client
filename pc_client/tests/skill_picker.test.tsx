/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SkillPicker } from '../src/renderer/src/components/conversation/SkillPicker'
import { LocalWorkspaceDialog } from '../src/renderer/src/components/work/LocalWorkspaceDialog'
import { directoryDefaults } from '../src/shared/models/local_workspace'
import { blankDraft, hasDraft, restoreQueuedDraft } from '../src/renderer/src/stores/app_store'

it('仅选技能也是草稿，队列退回后保留本机和云端同名技能', () => {
  const draft = { ...blankDraft, skillRefs: ['/技能「日报」'] }
  expect(hasDraft(draft)).toBe(true)
  expect(restoreQueuedDraft(draft, '/技能「日报」 /本地技能「日报」 汇总\n/技能「交付检查」 核对')).toEqual({
    text: '汇总\n核对', skillRefs: ['/技能「日报」', '/本地技能「日报」', '/技能「交付检查」'],
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const skills = [
  { id: 'shared01', name: '交付检查', description: '检查 ArkTS 兼容性' },
  { id: 'shared02', name: '交付检查', description: '检查材料' },
  { id: 'local:日报', name: '日报', description: '本机项目技能', local: true },
]

function open() {
  const actions = { onPick: vi.fn(), onAdd: vi.fn(), onManage: vi.fn() }
  render(<SkillPicker skills={skills} {...actions} />)
  const search = screen.getByRole('textbox', { name: '搜索技能' })
  return { ...actions, search }
}

it('搜索简介保留同名技能的完整标识，输入法确认不会误选', () => {
  const { search, onPick } = open()
  fireEvent.change(search, { target: { value: ' arkts ' } })
  expect(screen.getByText('交付检查 · shared01')).toBeTruthy()
  expect(screen.queryByText('交付检查 · shared02')).toBeNull()
  fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
  expect(onPick).not.toHaveBeenCalled()
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(onPick).toHaveBeenCalledWith(skills[0])
})

it('搜索无结果仍能导入或管理，清空后能选本地技能', () => {
  const { search, onPick, onAdd, onManage } = open()
  fireEvent.change(search, { target: { value: '无匹配' } })
  expect(screen.getByRole('status').textContent).toBe('没有匹配的技能')
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(onPick).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('从本地添加技能'))
  fireEvent.click(screen.getByText('管理技能'))
  expect(onAdd).toHaveBeenCalledOnce()
  expect(onManage).toHaveBeenCalledOnce()
  fireEvent.keyDown(search, { key: 'Escape' })
  fireEvent.click(screen.getByText('日报'))
  expect(onPick).toHaveBeenCalledWith(skills[2])
})

it('首次导入先配置目录，核对内容并点击保存后才写入技能', async () => {
  const content = '---\r\nname: "需求评审"\r\n---\r\n核对验收条件'
  const file = Object.assign(new File([content], 'SKILL.md'), { text: async () => content })
  const workspace = { suggestedRoot: 'D:/project', paths: directoryDefaults('D:/project', {}),
    overrides: {}, items: [], warnings: [], missing: [] }
  const localWorkspace = vi.fn().mockResolvedValueOnce({ ...workspace, configured: false })
    .mockResolvedValue({ ...workspace, configured: true })
  vi.stubGlobal('api', { localWorkspace })
  render(<LocalWorkspaceDialog id="p" initialSection="skills" skillFile={file} onClose={vi.fn()} />)
  fireEvent.click(await screen.findByText('保存目录'))
  await screen.findByDisplayValue('需求评审')
  expect(localWorkspace).toHaveBeenCalledTimes(2)
  expect(localWorkspace).toHaveBeenLastCalledWith('p', { op: 'configure', paths: {} })
  fireEvent.click(screen.getByLabelText('在此项目中启用'))
  fireEvent.click(screen.getByText('保存'))
  await screen.findByText('已保存到本机')
  expect(localWorkspace).toHaveBeenLastCalledWith('p', {
    op: 'save', name: '需求评审', kind: 'skills', enabled: false, content,
  })
})
