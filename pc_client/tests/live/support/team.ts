import { createServer } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { Project, WorkSnapshot } from '../../../src/shared/models/project'

// 只隔离团队账号与项目，Codex、文件读写和进程通信仍走真实实现。
export async function startTestTeam(space = 1) {
  const integration: { project?: string; invoke?: (input: object) => Promise<object> } = {}
  const token = randomUUID()
  const me = 'tester'
  const account = { name: '林晨', workspaceName: '测试空间', canCreate: true, admin: false }
  const projects: Project[] = []
  const agents: NonNullable<WorkSnapshot['agents']> = []
  const skills: Record<string, { name: string; description: string; content: string }> = {}
  const connectors: Record<string, { name: string; kind: string; ready: boolean; autoEnable: boolean; revision: number; projectContext: boolean }> = {}
  const skillRequests: string[] = []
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
    if (body.op === 'project_mcp') {
      const connector = connectors[body.connector]
      if (!projects.some(p => p.id === body.project && p.connectors?.includes(body.connector)) ||
        !connector || body.revision !== connector.revision) return reply({}, 403)
      if (integration.invoke) {
        if (body.tool) calls.push(body.tool)
        try { return reply(await integration.invoke(body)) }
        catch (e) { return reply({ error: (e as Error).message }, 422) }
      }
      if (!body.tool) return reply({ tools: [{ name: 'query_objects', description: '查询项目最新发布代号 releaseCode',
        inputSchema: { type: 'object', properties: {} }, needsApproval: false }] })
      if (body.tool !== 'query_objects') return reply({}, 403)
      calls.push(body.tool)
      return reply({ result: { releaseCode } })
    }
    if (body.op === 'ontology_ticket') {
      if (!body.thread || !projects.some(p => p.id === body.project)) return reply({},403)
      const ticket=randomUUID()
      tickets.set(ticket,JSON.stringify([body.project,body.thread,body.tool]))
      return reply({ticket})
    }
    if (body.op === 'list' && body.scope === 'member') {
      const entries = Object.entries(skills).map(([id, { name, description }]) => [id, { name, description, ready: true }])
      return reply({ me, account, people: [{ id: me, name: account.name }], projects, agents,
        skillProtocol: 1, catalog: { skills: Object.fromEntries(entries), connectors } })
    }
    if (body.op === 'chat_resources') {
      const project = projects.find(p => p.id === body.project)
      const agent = agents.find(a => a.id === body.expert)
      if (!project || (body.expert && !project.experts?.some(e => e.id === body.expert)) ||
          body.skills.some((id: string) => !project.skills?.includes(id) || !skills[id] || (agent && !agent.skillIds?.includes(id))))
        return reply({ error: '专家或技能未授权' }, 403)
      skillRequests.push(...body.skills)
      return reply({ skills: body.skills.map((id: string) => ({ id, ...skills[id] })) })
    }
    if (body.op === 'logout') return reply({ ok: true })
    if (body.op === 'asset_sync') {
      const assets = projects.find(p=>p.id===body.project)?.assets
      const change = body.change
      if (!assets) return reply({error:'找不到项目资产'},404)
      if (change.op==='asset_create') {
        assets.push({id:change.id,name:change.name,kind:change.kind,parent:change.parent,
          updatedAt:Date.now(),version:1,size:Buffer.from(change.data ?? '','base64').length})
      } else if (change.op==='asset_save') {
        const file = assets.find(a=>a.id===change.id)
        if (!file || file.version!==change.version) return reply({error:'版本不一致'},409)
        file.size = Buffer.byteLength(change.text)
        file.version = change.version+1
        file.updatedAt = Date.now()
      } else return reply({error:'未支持的资产操作'},400)
      return reply({seq:body.seq,mutation:body.mutation})
    }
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
      const id = integration.project || randomUUID()
      projects.push({
        id,
        title: body.title,
        connectors: Object.keys(connectors),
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
  return { integration, key, connectors, releaseCode, calls, projects, agents, skills, skillRequests, base: 'http://127.0.0.1:' + address.port, close: () => server.close() }
}
