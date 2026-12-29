import { createServer } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { Project } from '../../../src/shared/models/project'

// 只隔离团队账号与项目，Codex、文件读写和进程通信仍走真实实现。
export async function startTestTeam(space = 1) {
  const token = randomUUID()
  const me = 'tester'
  const account = { name: '林晨', workspaceName: '测试空间', canCreate: true, admin: false }
  const projects: Project[] = []
  const agents: { id: string; role: string }[] = []
  const releaseCode = 'RC-' + randomUUID().slice(0, 8)
  const tickets = new Map<string, string>()
  const key = randomBytes(32).toString('hex')
  const previews = new Map<string, { thread:string; project:string; apply:()=>void }>()
  const calls: string[] = []
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const reply = (value: object, status = 200) => res.writeHead(status).end(JSON.stringify(value))
    if (req.method !== 'POST' || !['/api/work/team','/mcp'].includes(req.url!)) return reply({}, 404)
    req.setEncoding('utf8')
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    if (req.url === '/mcp') {
      if (req.headers.authorization !== 'Bearer ' + key) return reply({},403)
      const rpc = (result: object) => reply({jsonrpc:'2.0', id:body.id, result})
      if (body.method === 'initialize') return rpc({protocolVersion:body.params.protocolVersion})
      if (body.method === 'notifications/initialized') return reply({},202)
      const {name, arguments:a} = body.params
      const ok = (structuredContent:object) => rpc({structuredContent})
      if (name === 'project_context') return ok({project:a.project, space, members:[{id:me}]})
      if (tickets.get(a.ticket) !== JSON.stringify([a.project,a.thread,name])) return reply({},403)
      tickets.delete(a.ticket)
      calls.push(name)
      const project = projects.find(p=>p.id===a.project)!
      if (name==='list_actions') return ok({version:'v1',actions:{Upsert:true,Remove:true},guide:{bindings:{
        save_task:{action:'Upsert',collection:'jobs',kind:'Task'},
        save_plan:{action:'Upsert',collection:'targets',kind:'Plan'},
        delete_plan:{action:'Remove',kind:'Plan'},
      }}})
      if (name==='preview_action') {
        const {jobs,targets,id,action} = a.input
        const row = jobs?.[0] ?? targets?.[0]
        const items = jobs ? (project.tasks ??= []) : project.plans!
        const before = items.find(item=>item.id===(row?.id ?? id)) ?? null
        const after = action==='Remove' ? null : {...row,id:before?.id ?? randomUUID(),rev:(before?.rev ?? -1)+1}
        const previewId = randomUUID()
        previews.set(previewId,{thread:a.thread,project:a.project,apply:()=>{
          if (before) items.splice(items.findIndex(i=>i.id===before.id),1)
          if (after) items.unshift(after)
        }})
        return ok({previewId,committed:false,version:'v1',changes:[{kind:jobs?'Task':'Plan',id:after?.id??id,before,after}]})
      }
      if (name==='execute_action') {
        const pending=previews.get(a.input.previewId)
        if (!pending || pending.thread!==a.thread || pending.project!==a.project) return reply({},403)
        previews.delete(a.input.previewId)
        pending.apply()
        return ok({receipt:a.input.previewId})
      }
      return ok({releaseCode})
    }
    if (body.op === 'login' && body.name === me && body.password === 'local-test')
      return reply({ me, token, workspaceId: space })
    if (req.headers.authorization !== 'Bearer ' + token) return reply({ error: '登录无效' }, 401)
    if (req.headers['x-workspace-id'] !== String(space)) return reply({ error: '空间不匹配' }, 403)
    if (body.op === 'ontology_ticket') {
      if (!body.thread || !projects.some(p => p.id === body.project)) return reply({},403)
      const ticket=randomUUID()
      tickets.set(ticket,JSON.stringify([body.project,body.thread,body.tool]))
      return reply({ticket})
    }
    if (body.op === 'list' && body.scope === 'member')
      return reply({ me, account, people: [{ id: me, name: account.name }], projects, agents })
    if (body.op === 'logout') return reply({ ok: true })
    if (body.op === 'save_plan' || body.op === 'delete_plan') {
      const plans = projects.find(p => p.id === body.project)?.plans
      if (!plans) return reply({ error: '找不到项目' }, 404)
      const old = plans.find(p => p.id === body.id)
      if ((body.id || body.op === 'delete_plan') && (!old || old.rev !== body.rev))
        return reply({ error: '目标计划已变化，请刷新' }, 400)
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
  return { key, releaseCode, calls, projects, agents, base: 'http://127.0.0.1:' + address.port, close: () => server.close() }
}
