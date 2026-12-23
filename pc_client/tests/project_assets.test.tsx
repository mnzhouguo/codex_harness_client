/** @vitest-environment jsdom */
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DialogHost } from '../src/renderer/src/components/AppDialog'
import { ProjectAssets } from '../src/renderer/src/components/work/ProjectAssets'

const folder = { kind: 'folder' as const, size: 0, updatedAt: 1, version: 1 }
const assets = [
  { ...folder, id: 'b', name: '资料', sortIndex: 2 },
  { ...folder, id: 'a', name: '研发', sortIndex: 1 },
  { ...folder, id: 'c', name: '子目录', parent: 'a', version: 2 },
]
const request = vi.fn()
const button = (name: string) => screen.getByRole('button', { name })
const tree = (name: string) =>
  within(screen.getByRole('complementary', { name: '项目文件' })).getByRole('button', { name })
function open(owner = true) {
  return render(
    <>
      <ProjectAssets assets={assets} project="p" title="协作" owner={owner} />
      <DialogHost />
    </>,
  )
}
beforeEach(() => {
  request.mockReset().mockResolvedValue({ id: 'new' })
  vi.stubGlobal('api', { workRequest: request })
  if (!HTMLElement.prototype.showPopover)
    Object.defineProperty(HTMLElement.prototype, 'showPopover', {
      configurable: true,
      value: vi.fn(function (this: HTMLElement) {
        this.style.display = 'block'
      }),
    })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  if (vi.isMockFunction(HTMLElement.prototype.showPopover))
    Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
})
it('creates Markdown in the right-clicked folder even when another folder was selected', async () => {
  open()
  fireEvent.click(tree('资料'))
  fireEvent.contextMenu(tree('研发'))
  fireEvent.click(button('新建文件'))
  expect(screen.getByRole('dialog').textContent).toContain('协作 / 研发')
  fireEvent.change(screen.getByPlaceholderText('输入名称，自动添加 .md'), { target: { value: '说明' } })
  fireEvent.click(button('创建'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(request).toHaveBeenCalledWith({
    op: 'asset_create',
    project: 'p',
    parent: 'a',
    kind: 'file',
    name: '说明.md',
  })
})
it('confirms deletion of exactly the listed subtree and sends its versions', async () => {
  open()
  fireEvent.contextMenu(tree('研发'))
  fireEvent.click(button('删除文件夹'))
  expect(screen.getByRole('dialog').textContent).toContain('及其中的 1 项内容')
  fireEvent.click(button('取消'))
  expect(request).not.toHaveBeenCalled()
  fireEvent.keyDown(tree('研发'), { key: 'Delete' })
  fireEvent.click(button('确认删除'))
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith({
      op: 'asset_delete',
      project: 'p',
      id: 'a',
      versions: { a: 1, c: 2 },
      confirm: true,
    }),
  )
})
function drag(source: string, target: string, y = 20) {
  const from = tree(source),
    to = tree(target)
  const dataTransfer = { setData: vi.fn() }
  vi.spyOn(to, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 40))
  fireEvent.dragStart(from, { dataTransfer })
  const over = createEvent.dragOver(to, { dataTransfer })
  Object.defineProperty(over, 'clientY', { value: y })
  fireEvent(to, over)
  fireEvent.drop(to, { dataTransfer })
  fireEvent.dragEnd(from)
}

it('supports a folder drop, edge insertion and moving back to root', async () => {
  open()
  drag('研发', '子目录')
  expect(request).not.toHaveBeenCalled()
  drag('资料', '子目录')
  expect(request).toHaveBeenCalledWith({
    op: 'asset_move',
    project: 'p',
    from: '',
    id: 'b',
    parent: 'c',
    ids: ['b'],
  })
  await waitFor(() => expect(tree('资料').draggable).toBe(true))
  drag('资料', '子目录', 4)
  expect(request).toHaveBeenLastCalledWith({
    op: 'asset_move',
    project: 'p',
    from: '',
    id: 'b',
    parent: 'a',
    ids: ['b', 'c'],
  })
  await waitFor(() => expect(tree('资料').draggable).toBe(true))
  drag('子目录', '全部文件')
  expect(request).toHaveBeenLastCalledWith({
    op: 'asset_move',
    project: 'p',
    from: 'a',
    id: 'c',
    parent: '',
    ids: ['a', 'b', 'c'],
  })
  await waitFor(() => expect(tree('资料').draggable).toBe(true))
})

it('uses persisted order for edge drops and disables dragging during search', async () => {
  open()
  const first = tree('研发'),
    second = tree('资料')
  expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  drag('资料', '研发', 4)
  await waitFor(() => expect(first.draggable).toBe(true))
  expect(request).toHaveBeenCalledWith({ op: 'asset_reorder', project: 'p', parent: '', ids: ['b', 'a'] })
  fireEvent.change(screen.getByPlaceholderText('搜索文件和文件夹'), { target: { value: '研发' } })
  expect(tree('研发').draggable).toBe(false)
})
it('keeps the tree read-only for a regular member', () => {
  open(false)
  const target = tree('研发')
  expect(target.draggable).toBe(false)
  fireEvent.contextMenu(target)
  fireEvent.keyDown(target, { key: 'Delete' })
  expect(screen.queryByText('删除文件夹')).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(request).not.toHaveBeenCalled()
})
