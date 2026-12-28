import config from '../client.config.json' with { type: 'json' }
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { startTestTeam } from '../tests/live/support/team.ts'

const team = await startTestTeam()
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
