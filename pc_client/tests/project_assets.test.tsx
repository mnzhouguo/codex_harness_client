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
  sessionStorage.clear()
  localStorage.clear()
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

const entries = [
  ...assets,
  {...folder,kind:'file' as const,id:'m',name:'说明.md',size:2048,parent:'c',updatedAt:Date.now()},
  {...folder,kind:'file' as const,id:'f',name:'附件.pdf',size:1024,available:false},
  {...folder,kind:'file' as const,id:'g',name:'附件.pdf',parent:'a',size:3072,updatedAt:Date.now()},
]
const list = () => within(screen.getByRole('table',{name:'资产列表'}))
const renderFiles = (owner=true,project='p')=>
  render(<ProjectAssets assets={entries} project={project} title="交付" owner={owner}/>)

it('filters the entire project by name, file type and local availability without reading content', () => {
  renderFiles()
  fireEvent.click(list().getByText('资料'))
  expect(screen.getByText('文件夹为空')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('搜索文件和文件夹'),{target:{value:'附件'}})
  expect(list().getAllByText('附件.pdf')).toHaveLength(2)
  expect(list().getByText('全部文件 / 研发')).toBeTruthy()
  fireEvent.click(button('筛选'))
  fireEvent.change(screen.getByLabelText('资产类型'),{target:{value:'pdf'}})
  fireEvent.change(screen.getByLabelText('本机状态'),{target:{value:'pending'}})
  fireEvent.click(button('完成'))
  expect(list().getAllByText('附件.pdf')).toHaveLength(1)
  fireEvent.click(list().getByText('附件.pdf'))
  expect(screen.getByText(/文件尚未同步到本机/)).toBeTruthy()
  fireEvent.click(button('返回列表'))
  fireEvent.click(button('清除全部'))
  expect(screen.getByText('文件夹为空')).toBeTruthy()
  expect(request).not.toHaveBeenCalled()
})

it('remembers local stars and card layout per project for read-only members',()=>{
  renderFiles(false)
  fireEvent.click(button('收藏 · 研发'))
  fireEvent.click(button('切换到卡片'))
  fireEvent.click(screen.getByRole('button',{name:/我的收藏/}))
  expect(screen.getAllByRole('listitem').some(a=>a.textContent?.includes('研发'))).toBe(true)
  cleanup()
  renderFiles(false,'different')
  expect(screen.getByRole('table',{name:'资产列表'})).toBeTruthy()
  expect(button('收藏 · 研发')).toBeTruthy()
  cleanup()
  renderFiles(false)
  const cards = within(screen.getByRole('list',{name:'资产卡片'}))
  expect(cards.getAllByRole('listitem')).toHaveLength(1)
  fireEvent.click(button('更多操作 · 研发'))
  expect(screen.queryByText('移动到…')).toBeNull()
  expect(screen.queryByText('删除文件夹')).toBeNull()
  fireEvent.click(button('定位到所在目录'))
  expect(cards.getAllByRole('listitem')).toHaveLength(3)
  expect(request).not.toHaveBeenCalled()
})

it('shows recently updated files and sorts them without overwriting directory order',()=>{
  renderFiles()
  fireEvent.click(screen.getByRole('button',{name:/最近更新/}))
  expect(list().getAllByRole('row')).toHaveLength(3)
  expect(list().getByText('全部文件 / 研发 / 子目录')).toBeTruthy()
  fireEvent.click(list().getByText('大小'))
  expect(list().getAllByRole('row')[1].textContent).toContain('3.0 KB')
  fireEvent.click(list().getByText('大小'))
  expect(list().getAllByRole('row')[1].textContent).toContain('2.0 KB')
  expect(tree('资料').draggable).toBe(false)
  fireEvent.click(screen.getByRole('button',{name:/全部资产/}))
  expect(tree('资料').draggable).toBe(true)
  expect(list().getAllByRole('row')[1].textContent).toContain('研发')
  expect(request).not.toHaveBeenCalled()
})

it('moves through the action menu while excluding the selected folder and descendants',async()=>{
  renderFiles()
  fireEvent.click(button('更多操作 · 研发'))
  fireEvent.click(button('移动到…'))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getAllByRole('option').map(o=>o.textContent)).toEqual(['全部文件','全部文件 / 资料'])
  fireEvent.change(dialog.getByLabelText('目标文件夹'),{target:{value:'b'}})
  fireEvent.click(button('确认移动'))
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull())
  expect(request).toHaveBeenCalledWith({op:'asset_move',project:'p',id:'a',from:'',parent:'b',ids:['a']})
})

it('confirms dropped files for the current folder, with no upload before confirmation',async()=>{
  renderFiles()
  fireEvent.click(list().getByText('研发'))
  const dataTransfer = {files:[new File(['hello'],'notes.md')],types:['Files']}
  fireEvent.drop(screen.getByRole('region',{name:'项目资产'}),{dataTransfer})
  expect(screen.getByRole('dialog').textContent).toContain('交付 / 研发')
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(button('确认上传'))
  await waitFor(()=>expect(request).toHaveBeenCalledWith({
    op:'asset_create',project:'p',kind:'file',parent:'a',name:'notes.md',data:'aGVsbG8=',confirm:true,
  }))
  cleanup()
  renderFiles(false)
  fireEvent.drop(screen.getByRole('region',{name:'项目资产'}),{dataTransfer})
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(request).toHaveBeenCalledTimes(1)
})

it('opens a linked file directly and returns without replacing the previous browser session',()=>{
  renderFiles(false)
  fireEvent.change(screen.getByLabelText('搜索文件和文件夹'),{target:{value:'说明'}})
  cleanup()
  const back = vi.fn()
  render(<ProjectAssets assets={entries} project="p" title="交付" owner={false} initialId="f" onReturn={back}/>)
  expect(screen.getByText(/文件尚未同步到本机/)).toBeTruthy()
  fireEvent.click(button('关闭预览'))
  expect(back).toHaveBeenCalledTimes(1)
  cleanup()
  renderFiles(false)
  expect((screen.getByLabelText('搜索文件和文件夹') as HTMLInputElement).value).toBe('说明')
  expect(list().getByText('全部文件 / 研发 / 子目录')).toBeTruthy()
})

it('asks for confirmation and checks the queued mutation when resolving a sync conflict', async()=>{
  render(<>
    <ProjectAssets assets={entries} project="p" title="交付" owner status="同步冲突" conflict={{count:2,last:'latest'}}/>
    <DialogHost/>
  </>)
  fireEvent.click(button('处理冲突'))
  expect(screen.getByRole('dialog').textContent).toContain('2 项待同步操作将取消')
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(button('备份并恢复'))
  await waitFor(()=>expect(request).toHaveBeenCalledWith({
    op:'asset_resolve',project:'p',last:'latest',confirm:true,
  }))
})

it('opens outlines on demand without overriding directory preferences across projects',()=>{
  const openFile = (project:string)=>{
    renderFiles(false,project)
    fireEvent.click(list().getByText('附件.pdf'))
  }
  const separator = ()=>screen.getByRole('separator',{name:'调整文件目录宽度'})
  openFile('p')
  expect(button('大纲').getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('button',{name:'保存'})).toBeNull()
  expect(screen.queryByRole('button',{name:'正文宽度'})).toBeNull()
  fireEvent.change(screen.getByLabelText('查找项目文件'),{target:{value:'说明'}})
  expect(button('说明.md')).toBeTruthy()
  fireEvent.click(button('清除文件搜索'))
  fireEvent.keyDown(separator(),{key:'ArrowRight'})
  expect(separator().getAttribute('aria-valuenow')).toBe('236')
  fireEvent.click(button('大纲'))
  const outline = ()=>screen.queryByRole('complementary',{name:'文档大纲'})
  const grip = screen.getByRole('separator',{name:'调整大纲宽度'})
  fireEvent.keyDown(grip,{key:'ArrowLeft'})
  expect(grip.getAttribute('aria-valuenow')).toBe('216')
  expect(separator().getAttribute('aria-valuenow')).toBe('236')
  fireEvent.click(button('收起文件目录'))
  expect(outline()).toBeTruthy()
  fireEvent.click(button('专注'))
  expect(outline()).toBeNull()
  fireEvent.click(button('显示文件目录'))
  fireEvent.keyDown(window,{key:'Escape'})
  expect(button('退出专注')).toBeTruthy()
  fireEvent.keyDown(window,{key:'Escape'})
  expect(button('显示文件目录')).toBeTruthy()
  expect(outline()).toBeTruthy()
  fireEvent.keyDown(window,{key:'Escape'})
  expect(list().getByText('资料')).toBeTruthy()
  cleanup()
  openFile('other')
  expect(separator().getAttribute('aria-valuenow')).toBe('220')
  expect(outline()).toBeNull()
  cleanup()
  openFile('p')
  fireEvent.click(button('显示文件目录'))
  expect(separator().getAttribute('aria-valuenow')).toBe('236')
  expect(outline()).toBeNull()
  fireEvent.click(button('大纲'))
  expect(screen.getByRole('separator',{name:'调整大纲宽度'}).getAttribute('aria-valuenow')).toBe('216')
  fireEvent.click(button('收起文档大纲'))
  expect(outline()).toBeNull()
  expect(tree('资料')).toBeTruthy()
  expect(request).not.toHaveBeenCalled()
})

it('keeps the live directory, folder expansion and search when opening files from the tree',()=>{
  const files = entries.map(a=>({...a,available:false}))
  const renderView = ()=>render(<ProjectAssets assets={files} project="p" title="交付" owner={false}/>)
  renderView()
  const key = Object.keys(localStorage).find(k=>k.startsWith('asset-layout-v1:'))!
  cleanup()
  localStorage.setItem(key,JSON.stringify({open:false,outline:true,width:248,page:'舒适'}))
  renderView()
  const directory = screen.getByRole('complementary',{name:'项目文件'})
  fireEvent.click(tree('资料'))
  expect(tree('资料').getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(tree('说明.md'))
  expect(screen.getByRole('complementary',{name:'项目文件'})).toBe(directory)
  expect(tree('资料').getAttribute('aria-expanded')).toBe('false')
  expect(tree('说明.md').getAttribute('aria-current')).toBe('true')
  expect(button('大纲').getAttribute('aria-expanded')).toBe('false')
  expect(screen.getByRole('separator').getAttribute('aria-valuenow')).toBe('248')
  fireEvent.click(button('大纲'))
  const search = screen.getByLabelText('查找项目文件') as HTMLInputElement
  fireEvent.change(search,{target:{value:'附件'}})
  const results = within(directory).getAllByText('附件.pdf')
  fireEvent.click(results[0])
  fireEvent.click(results[1])
  expect(search.value).toBe('附件')
  expect(screen.getByRole('complementary',{name:'文档大纲'})).toBeTruthy()
  expect(screen.getByRole('complementary',{name:'项目文件'})).toBe(directory)
  fireEvent.click(button('返回列表'))
  expect(screen.getByRole('complementary',{name:'项目文件'})).toBe(directory)
  expect(screen.getByText('文件夹为空')).toBeTruthy()
  expect(tree('资料').getAttribute('aria-expanded')).toBe('false')
  expect(request).not.toHaveBeenCalled()
})

it('expands from the button directly before View and returns to the same document',()=>{
  renderFiles(false)
  const assets = screen.getByRole('region',{name:'项目资产'})
  const expanded = ()=>assets.getAttribute('data-expanded')
  fireEvent.click(list().getByText('附件.pdf'))
  expect(expanded()).toBe('false')
  const reader = screen.getByRole('region',{name:'文件工作区'})
  expect(button('全屏').nextElementSibling).toBe(button('视图'))
  fireEvent.click(button('全屏'))
  expect(expanded()).toBe('true')
  expect(assets.getAttribute('data-rail')).toBe('true')
  fireEvent.click(button('专注'))
  expect(assets.getAttribute('data-rail')).toBe('false')
  fireEvent.keyDown(window,{key:'Escape'})
  expect(assets.getAttribute('data-rail')).toBe('true')
  expect(screen.getByRole('complementary',{name:'项目文件'})).toBeTruthy()
  fireEvent.keyDown(window,{key:'Escape'})
  expect(expanded()).toBe('false')
  expect(screen.getByRole('region',{name:'文件工作区'})).toBe(reader)
  fireEvent.click(button('返回列表'))
  expect(button('全屏').nextElementSibling).toBe(button('视图'))
  fireEvent.click(button('全屏'))
  expect(expanded()).toBe('true')
  fireEvent.click(list().getByText('附件.pdf'))
  expect(expanded()).toBe('true')
  fireEvent.click(button('退出全屏'))
  expect(expanded()).toBe('false')
  expect(button('视图')).toBeTruthy()
  expect(button('返回列表')).toBeTruthy()
})
