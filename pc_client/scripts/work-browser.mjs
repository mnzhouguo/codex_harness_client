import config from '../client.config.json' with { type: 'json' }
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { startTestTeam } from '../tests/live/support/team.ts'

const team = await startTestTeam()
const root = mkdtempSync(join(tmpdir(), 'pc-browser-test-'))
writeFileSync(join(root, config.storage.browser), JSON.stringify({ cloudBaseUrl: team.base }))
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
