import { expect, test } from '@playwright/test'
import { launchLiveApp } from './support/launch'

test('项目动态支持键盘检索、查看异常、跳转并返回原来的计划和待办视图', async () => {
  const live = await launchLiveApp({})
  const { page, team } = live
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  const panel = (name:string) => page.getByRole('complementary',{name,exact:true})
  const rows = page.locator('.activity-row')
  try {
    const now = Date.now()
    const actor = 'tester'
    team.projects.push({
      id:'feed', title:'采购动态验收', owner:actor, members:[actor], phase:'ready',
      plans:[{id:'p',title:'首批采购',stage:'doing',rev:1,updated:now-3000}],
      tasks:[{id:'t',plan:'p',title:'核验报价',status:'review',assignee:actor,priority:'normal',
        rev:0,due:'2020-01-01',days:1,criteria:'逐条核对'}],
      events:[
        {actor,op:'return',created:now,rev:3,detail:{reason:'复查报价有效期'}},
        {actor,op:'verify',created:now-1000,rev:2,detail:{results:['pass','missing'],report:'补齐回执'.repeat(40)}},
        {actor,op:'create',created:now-5000,rev:1},
      ],
    })
    await page.getByRole('link',{name:'项目',exact:true}).click()
    await page.locator('.project-entry').filter({hasText:'采购动态验收'}).click()
    await expect(rows).toHaveCount(4)
    await page.getByRole('group',{name:'筛选动态'}).getByRole('button',{name:/异常记录/}).click()
    await expect(rows).toHaveCount(2)
    await button('展开全文').click()
    await button('收起').click()
    await page.keyboard.press('/')
    const search = page.getByLabel('搜索动态')
    await expect(search).toBeFocused()
    await search.fill('报价')
    await expect(rows).toHaveCount(1)
    await search.fill('')
    await button('筛选').click()
    await page.getByLabel('按动态类型筛选').selectOption('plan')
    await button('完成').click()
    await expect(rows).toHaveCount(1)
    await button('查看目标计划 · 首批采购').click()
    await expect(panel('目标计划详情').getByRole('heading',{name:'首批采购'})).toBeVisible()
    await panel('目标计划详情').getByLabel('关闭',{exact:true}).click()
    await expect(rows).toHaveCount(1)
    await button('清除全部').click()
    await page.keyboard.press('v')
    await expect(button('切换到时间线')).toBeVisible()
    await rows.first().click()
    await expect(panel('动态详情')).toContainText('复查报价有效期')
    await page.keyboard.press('j')
    await expect(panel('动态详情')).toContainText('待补充 1 项')
    await page.keyboard.press('Escape')
    await expect(panel('动态详情')).toHaveCount(0)
    await page.getByLabel('我负责的').check()
    const late = page.getByRole('group',{name:'待办范围'}).getByRole('button',{name:/已逾期/})
    await late.click()
    await page.getByTitle('核验报价',{exact:true}).click()
    await expect(panel('任务详情').getByRole('heading',{name:'核验报价'})).toBeVisible()
    await button('返回动态').click()
    await expect(late).toHaveAttribute('aria-pressed','true')
    await expect(page.getByLabel('我负责的')).toBeChecked()
    await expect(button('切换到时间线')).toBeVisible()
    await button('项目配置').click()
    await rows.first().click()
    await expect(panel('动态详情')).toBeVisible()
    await expect(button('项目配置')).toHaveAttribute('aria-pressed','false')
    await button('项目配置').click()
    await expect(panel('动态详情')).toHaveCount(0)
    expect(team.calls).toEqual([])
  } finally {
    await live.close()
  }
})
