import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

// 只隔离团队账号与项目，Codex、文件读写和进程通信仍走真实实现。
export async function startTestTeam() {
  const token = randomUUID()
  const me = 'tester'
  const account = { name: '林晨', workspaceName: '测试空间', canCreate: true, admin: false }
  const projects: object[] = []
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const reply = (value: object, status = 200) => res.writeHead(status).end(JSON.stringify(value))
    if (req.method !== 'POST' || req.url !== '/api/work/team') return reply({}, 404)
    req.setEncoding('utf8')
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    if (body.op === 'login' && body.name === me && body.password === 'local-test')
      return reply({ me, token, workspaceId: 1 })
    if (req.headers.authorization !== 'Bearer ' + token) return reply({ error: '登录无效' }, 401)
    if (body.op === 'list' && body.scope === 'member')
      return reply({ me, account, people: [{ id: me, name: account.name }], projects })
    if (body.op === 'logout') return reply({ ok: true })
    if (body.op === 'create' && Object.keys(body).sort().join() === 'goal,op,title') {
      const id = randomUUID()
      projects.push({
        id,
        title: body.title,
        goal: body.goal,
        phase: 'draft',
        owner: me,
        members: [me],
        events: [{ op: 'create', actor: me, rev: 0, created: Date.now() }],
      })
      return reply({ id })
    }
    return reply({ error: '无效的团队测试请求' }, 400)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('无法启动团队测试服务')
  return { base: 'http://127.0.0.1:' + address.port, close: () => server.close() }
}
