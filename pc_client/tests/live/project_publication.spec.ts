import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('隔离交付库：真实建模任务与项目 MCP 确认', async () => {
  const file = process.env.ONTOLOGY_TEST_BRIDGE
  test.skip(!file, '由本体平台隔离联调脚本启动')
  const { bridgeUrl, keyFile, project, connector } = JSON.parse(readFileSync(file!, 'utf8'))
  expect(bridgeUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  const live = await launchLiveApp({})
  const { page, team } = live
  const call = async (method: string, data = {}) => {
    const response = await fetch(bridgeUrl + '/' + method, {method:'POST',
      headers: {'content-type':'application/json', authorization: 'Bearer '+readFileSync(keyFile,'utf8')},
      body: JSON.stringify(data)})
    const result = await response.json()
    if (!response.ok) throw Error(result.error)
    return result
  }
  try {
    await page.evaluate(ontology => window.api.saveSettings({ontology}), { bridgeUrl, keyFile, jobs:true })
    const dialog=page.getByRole('dialog').filter({hasText:'本体建模与业务分析'})
    await dialog.getByRole('button', {name:'确定',exact:true}).click({timeout:60000})
    for (let i=0;i<240;i++) {
      if ((await call('state')).ready) break
      if (await dialog.isVisible()) await dialog.getByRole('button',{name:'确定',exact:true}).click()
      await new Promise(resolve=>setTimeout(resolve,1000))
    }
    expect((await call('state')).ready).toBe(true)
    team.integration.project=project
    team.integration.invoke=async data=>{
      const result=await call('connector',data)
      if ('tool' in data && data.tool==='execute_action') {
        const {result:snapshot}=await call('connector',{...data,tool:'query_objects',input:{},previewId:undefined})
        Object.assign(team.projects[0],{plans:snapshot.plans,tasks:snapshot.tasks})
      }
      return result
    }
    team.connectors[connector]={ name:'研发本体', kind:'mcp', projectContext:true,ready:true,revision:1,autoEnable:true }
    await page.getByRole('link',{name:'项目',exact:true}).click()
    const button=(name:string)=>page.getByRole('button',{name,exact:true})
    await button('新建项目').click()
    await page.getByLabel('项目名称').fill('隔离交付项目')
    await page.getByLabel('项目目标').fill('联调验收')
    await button('创建项目').click()
    await button('发起项目对话').waitFor()
    const workspace=page.url()
    await button('发起项目对话').click()
    await sendTask(page,'请用当前研发本体连接器的 list_actions、query_objects 查询已发布动作和真实计划，给已有的专家接入计划新增一项名为“桌面端接口验收”的任务，工期2天，验收标准为接口回读通过，暂不指派人员。严格按 CreateTask 的契约调用 preview_action 并等待我确认，不要提交。')
    await waitTurnDone(page)
    console.log('项目调用', team.calls)
    expect(team.calls).toEqual(expect.arrayContaining(['list_actions','query_objects','preview_action']))
    expect((await call('state')).tasks).toBe(0)
    await button('确认写入项目').click()
    const confirmation=page.getByRole('dialog',{name:'确认写入当前项目'})
    await expect(confirmation).toContainText('桌面端接口验收')
    expect((await call('state')).tasks).toBe(0)
    await confirmation.getByRole('button',{name:'确认写入',exact:true}).click()
    await expect.poll(async()=> (await call('state')).tasks,{timeout:30000}).toBe(1)
    await expect(page.locator('.ontology-preview')).toContainText('已提交')
    expect(team.calls.filter(k=>k==='execute_action')).toHaveLength(1)
    await page.goto(workspace)
    await page.locator('.project-tabs button').filter({hasText:'目标计划'}).click({timeout:10000})
    await button('查看「专家接入」的任务').click({timeout:10000})
    await button('新建任务').click()
    const editor=page.getByRole('form',{name:'新建任务'})
    await editor.getByLabel('任务名称').fill('手工表单验收',{timeout:10000})
    await editor.getByLabel('验收标准').fill('项目刷新后读回新任务')
    expect((await call('state')).tasks).toBe(1)
    await button('创建任务').click()
    await expect.poll(async()=> (await call('state')).tasks,{timeout:15000}).toBe(2)
    await expect(button('手工表单验收')).toBeVisible()
    expect(team.calls.slice(-3)).toEqual(['list_actions','preview_action','execute_action'])
  } catch(error) {
    console.log('测试调用',team.calls)
    if (!page.isClosed()) console.log('当前界面',await page.locator('button:visible,[role=alert],h2:visible').allTextContents().catch(()=>[]))
    throw error
  } finally { await live.close() }
})
