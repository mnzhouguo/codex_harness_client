import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { Project, Task } from '../../../src/shared/models/project'

// 只隔离团队账号与项目，Codex、文件读写和进程通信仍走真实实现。
export async function startTestTeam(space = 1) {
  const token = randomUUID()
  const me = 'tester'
  const account = { name: '林晨', workspaceName: '测试空间', canCreate: true, admin: false }
  const projects: Project[] = []
  const releaseCode = 'RC-' + randomUUID().slice(0, 8)
  const tickets = new Map<string, string>()
  const previews = new Map<string, { project: Project; thread: string; after: Task }>()
  const calls: string[] = []
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const reply = (value: object, status = 200) => res.writeHead(status).end(JSON.stringify(value))
    if (req.method !== 'POST' || req.url !== '/api/work/team') return reply({}, 404)
    req.setEncoding('utf8')
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    if (body.op === 'login' && body.name === me && body.password === 'local-test')
      return reply({ me, token, workspaceId: space })
    if (req.headers.authorization !== 'Bearer ' + token) return reply({ error: '登录无效' }, 401)
    if (req.headers['x-workspace-id'] !== String(space)) return reply({ error: '空间不匹配' }, 403)
    if (body.op === 'ontology_ticket' || body.op === 'ontology') {
      const scope = JSON.stringify([body.project, body.thread, body.tool])
      if (!body.thread || !projects.some(p => p.id === body.project)) return reply({}, 403)
      if (body.op === 'ontology_ticket') {
        const ticket = randomUUID()
        tickets.set(ticket, scope)
        return reply({ ticket })
      }
      if (tickets.get(body.ticket) !== scope) return reply({}, 403)
      tickets.delete(body.ticket)
      calls.push(body.tool)
      if (body.tool === 'preview_action' && body.input?.action === 'ApplyProjectPlan' && body.input.tasks?.length === 1) {
        const project = projects.find(p => p.id === body.project)!
        const [task] = body.input.tasks
        if (!project.plans?.some(p => p.id === task.plan)) return reply({ error: '计划不存在' }, 400)
        const before = project.tasks?.find(t => t.id === task.id) ?? null
        const after = { ...task, id: before?.id ?? randomUUID(), rev: (before?.rev ?? -1) + 1 }
        const previewId = randomUUID()
        previews.set(previewId, { project, thread: body.thread, after })
        return reply({ previewId, changes: [{ kind: 'Task', id: after.id, before, after }] })
      }
      if (body.tool === 'execute_action' && previews.has(body.input?.previewId)) {
        const { previewId } = body.input
        const { project, thread, after } = previews.get(previewId)!
        if (thread !== body.thread || project.id !== body.project) return reply({}, 403)
        previews.delete(previewId)
        project.tasks = [after, ...(project.tasks ?? []).filter(t => t.id !== after.id)]
        return reply({ receipt: previewId })
      }
      if (body.tool === 'query_objects') return reply({ releaseCode })
      return reply({ tools: ['query_objects'] })
    }
    if (body.op === 'list' && body.scope === 'member')
      return reply({ me, account, people: [{ id: me, name: account.name }], projects })
    if (body.op === 'logout') return reply({ ok: true })
    if (body.op === 'save_plan' || body.op === 'delete_plan') {
      const plans = projects.find(p => p.id === body.project)?.plans
      if (!plans) return reply({ error: '找不到项目' }, 404)
      const old = plans.find(p => p.id === body.id)
      if ((body.id || body.op === 'delete_plan') && (!old || old.rev !== body.rev))
        return reply({ error: '计划已变化，请刷新' }, 400)
      if (old) plans.splice(plans.indexOf(old), 1)
      if (body.op === 'save_plan') {
        const { title, description, stage, due, assignee } = body
        plans.unshift({ title, description, stage, due, assignee, id: old?.id ?? randomUUID(), rev: (old?.rev ?? -1) + 1 })
      }
      return reply({ receipt: randomUUID() })
    }
    if (body.op === 'create' && Object.keys(body).sort().join() === 'goal,op,title') {
      const id = randomUUID()
      projects.push({
        id,
        title: body.title,
        goal: body.goal,
        phase: 'draft',
        owner: me,
        members: [me],
        plans: [],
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
  return { releaseCode, calls, base: 'http://127.0.0.1:' + address.port, close: () => server.close() }
}
