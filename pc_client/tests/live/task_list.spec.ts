import { createTimelineItem } from '../../src/shared/models/message'
import { expect, test } from '@playwright/test'
import { launchLiveApp } from './support/launch'

test('任务列表在项目和个人入口共用详情与对话，行内编辑通过云端回读并恢复筛选', async () => {
  const live = await launchLiveApp({})
  const { page, team } = live
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const list = page.getByRole('table', { name: '任务列表' })
  const panel = page.getByRole('complementary', { name: '任务详情' })
  try {
    const task = { id: 'one', title: '订单联调', status: 'todo', rev: 0, plan: 'plan', assignee: 'tester',
      priority: 'normal' as const, days: 3, due: '2030-01-01', criteria: '校验字段', dependencies: ['two'] }
    team.projects.push({ id: 'supply', title: '采购任务验收', phase: 'ready', owner: 'tester', members: ['tester'],
      plans: [{ id: 'plan', title: '采购一期', stage: 'doing' }, { id: 'second', title: '采购二期', stage: 'todo' }],
      tasks: [task, { ...task, id: 'two', title: '提交订单', status: 'done', dependencies: [] }] })
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await page.getByText('采购任务验收', { exact: true }).click()
    await page.locator('.project-tabs button').filter({hasText: '任务'}).click()
    await expect(list.getByRole('row')).toHaveCount(2)
    await button('修改状态').click()
    await button('执行中').click()
    await expect(list).toContainText('执行中')
    await button('修改优先级').click()
    await button('紧急').click()
    await expect(list).toContainText('紧急')
    await button('修改目标计划').click()
    await button('采购二期').click()
    await expect(list).toContainText('采购二期')
    await page.getByRole('button', { name: /^修改截止日期/ }).click()
    await page.getByLabel('选择截止日期').fill('2031-01-02')
    await button('确定').click()
    await expect(list.locator('time')).toHaveAttribute('datetime', '2031-01-02')
    expect(team.projects[0].tasks?.find(t => t.id === 'one')).toMatchObject({
      status: 'doing', priority: 'urgent', plan: 'second', due: '2031-01-02', dependencies: ['two'], rev: 4,
    })
    await page.getByLabel('搜索项目任务').fill('联调')
    await button('筛选').click()
    await page.getByRole('group', { name: '按优先级筛选' }).getByRole('button', { name: '紧急' }).click()
    await button('完成').click()
    await button('截止日期').click()
    await button('订单联调').click()
    await expect(panel.getByText('校验字段')).toBeVisible()
    await button('编辑任务').click()
    await page.getByLabel('任务名称', { exact: true }).fill('草稿内容')
    await page.keyboard.press('Escape')
    await button('放弃修改').click()
    await expect(panel.getByRole('heading', {name:'订单联调'})).toBeVisible()
    await panel.getByRole('button', { name: '关闭', exact: true }).click()
    await page.getByRole('link', { name: '我的任务' }).click()
    await button('订单联调').click()
    await expect(panel.getByRole('link', { name: '采购任务验收' })).toBeVisible()
    await expect(page).toHaveURL(/#\/tasks$/)
    await button('发起任务对话').click()
    await expect(page.getByLabel('对话消息')).toBeVisible()
    await page.getByLabel('对话消息').fill('继续核对报价')
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await page.locator('.project-entry').filter({ hasText: '采购任务验收' }).click()
    await page.locator('.project-tabs button').filter({hasText: '任务'}).click()
    await expect(page.getByLabel('搜索项目任务')).toHaveValue('联调')
    await expect(page.getByText('优先级 · 紧急')).toBeVisible()
    await expect(list.getByRole('columnheader', { name: '截止日期' })).toHaveAttribute('aria-sort', 'ascending')
    await list.getByRole('row').last().hover()
    await button('发起任务对话 · 订单联调').click()
    await expect(page.getByLabel('对话消息')).toHaveValue('继续核对报价')
  } finally {
    await live.close()
  }
})

test('任务看板、快捷连续创建、批量操作和任务交付文件可以衔接使用', async () => {
  const live = await launchLiveApp({
    files:{'确认单.txt':'采购核验已通过'},
    history: (cwd,origin) => [{
      id:'supply-history', ownerId:'tester', workspaceId:1, origin, title:'核验采购合同',
      updatedAt:new Date().toISOString(), threadId:null, engine:'codex',
      environment:{cwd, model:'', providerId:'', knowledgeBaseLabel:'', expertSkillRoots:[],
        project:{projectId:'supply',projectTitle:'采购验收',taskId:'one',taskTitle:'订单校验',
          connectorIds:[],skillIds:[],expertIds:[]}},
      messages:[
        createTimelineItem({kind:'userText',id:'m1',text:'检查采购合同'}),
        createTimelineItem({kind:'fileChange',id:'m2',paths:['确认单.txt']}),
        createTimelineItem({kind:'assistantText',id:'m3',text:'采购合同已核验，确认单可供查阅。'}),
      ],
    }],
  })
  const { page, team } = live
  const button = (name: string) => page.getByRole('button', {name, exact:true})
  const tasks = page.getByRole('region',{name:'项目任务'})
  try {
    team.projects.push({ id:'supply', title:'采购验收', phase:'ready', owner:'tester', members:['tester'],
      plans:[{id:'plan',title:'采购一期',stage:'doing'}],
      tasks:[{id:'one',title:'订单校验',assignee:'tester',status:'todo',plan:'plan',rev:0,days:2,
        criteria:'验收字段',priority:'normal'}] })
    await page.getByRole('link',{name:'项目',exact:true}).click()
    await page.locator('.project-entry').filter({hasText:'采购验收'}).click()
    await page.locator('.project-tabs button').filter({hasText:'任务'}).click()
    await expect(button('订单校验')).toBeVisible()
    await page.keyboard.press('n')
    const title = page.getByLabel('快捷任务名称')
    await title.fill('复核清单')
    const criteria = page.getByLabel('快捷验收标准')
    await criteria.fill('通过校验')
    await criteria.press('Control+Enter')
    await expect(title).toHaveValue('')
    await title.fill('提交回执')
    await criteria.fill('核对签字')
    await button('创建').click()
    await expect(title).toHaveCount(0)
    await page.getByLabel('全选可编辑任务').click()
    await button('批量修改优先级').click()
    await button('高').click()
    await button('确认修改').click()
    await expect(page.getByText('已更新 3 条任务')).toBeVisible()
    expect(team.projects[0].tasks?.map(t => t.priority)).toEqual(['high','high','high'])
    await page.keyboard.press('v')
    const doing = page.locator('[data-lane="doing"]')
    const card = page.locator('article').filter({hasText:'订单校验'})
    await card.dragTo(doing)
    await expect(doing.getByText('订单校验')).toBeVisible()
    expect(team.projects[0].tasks?.find(t => t.id==='one')).toMatchObject({status:'doing',rev:2})
    await button('切换到列表').click()
    await tasks.getByRole('button',{name:'视图',exact:true}).click()
    await page.getByLabel('列表分组').selectOption('status')
    await page.getByRole('checkbox',{name:'截止日期',exact:true}).uncheck()
    await button('完成').click()
    await expect(tasks.getByRole('columnheader',{name:'截止日期'})).toHaveCount(0)
    await button('订单校验').click()
    await tasks.getByRole('button',{name:/^对话记录/}).click()
    await expect(tasks.getByText('核验采购合同')).toBeVisible()
    await button('交付结果').click()
    await expect(tasks.getByText('采购合同已核验，确认单可供查阅。')).toBeVisible()
    await tasks.getByRole('button',{name:/确认单\.txt/}).click()
    await expect(page).toHaveURL(/#\/$/)
    await expect(page.getByText('采购核验已通过',{exact:false}).first()).toBeVisible()
  } finally { await live.close() }
})
