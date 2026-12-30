import config from '../client.config.json' with { type: 'json' }
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { startTestTeam } from '../tests/live/support/team.ts'

const team = await startTestTeam()
if (process.env.TEST_CONNECTORS) {
  team.connectors.graph = { name: '本体', kind: 'mcp', revision: 1, ready: true, projectContext: true, autoEnable: true }
  if (process.env.TEST_CONNECTORS === 'many') {
    for (const name of ['会议纪要', '需求管理', '仓库', '文档', '知识库', '团队日历', '代码评审', '项目资料', '研发数据', '流程审批', '服务监控']) {
      team.connectors[name] = { ...team.connectors.graph, name, projectContext: false, ready: name !== '仓库', autoEnable: false }
    }
  }
  team.agents.push({ id: 'manager', role: '项目管理专家', connectorIds: ['graph'] })
  team.projects.push({ id: 'connected', title: '连接器验收项目', owner: 'tester', members: ['tester'], phase: 'draft',
    connectors: Object.keys(team.connectors), experts: [{ id: 'manager' }], tasks: [], plans: [] })
}
const root = mkdtempSync(join(tmpdir(), 'pc-browser-test-'))
config.team.baseUrl = team.base
writeFileSync(join(root, 'client.config.json'), JSON.stringify(config))
process.env.PC_CLIENT_CONFIG_DIR = root
process.env.PC_CLIENT_STORE_ROOT = root
process.env.PC_CLIENT_PORT = '5185'
const server = await createServer()
process.once('SIGINT', () => {
  team.close()
  void server.close()
})
await server.listen()
server.printUrls()
console.log('本机测试账号 tester，密码 local-test')
