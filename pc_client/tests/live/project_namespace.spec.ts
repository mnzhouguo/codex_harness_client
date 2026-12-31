import { expect, test } from '@playwright/test'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { JsonRpcClient } from '../../src/core/json_rpc_client'
import { AppServerSession } from '../../src/main/runtime/app_server_session'
import { prepareConnectors, projectToolNamespace } from '../../src/main/conversation/connector_tools'

test('本机内核通过独立命名空间分发项目工具', async () => {
  const binary = process.env.MCP_TEST_BINARY
  test.skip(!binary, '需要指定本机 app-server 程序')
  test.setTimeout(240000)
  const root = mkdtempSync(join(tmpdir(), 'pc-namespace-'))
  const calls: string[] = []
  const connector = await prepareConnectors({ connectorRequest: async (_:unknown, __:unknown, tool?:string) => {
    if (tool) { calls.push(tool); return {result:{fixture:'verified'}} }
    return { tools: ['list_actions','execute_action','verify_action'].map(name => ({name,inputSchema:{type:'object'}})) }
  }} as any, {id:'chat',ownerId:'member',environment:{project:{projectId:'demo'}},messages:[]} as any,
  {me:'member',projects:[{id:'demo',members:['member'],connectors:['test']}],
    catalog:{connectors:{test:{name:'fixture',kind:'mcp',ready:true,projectContext:true,autoEnable:true,revision:1}}}} as any)
  expect(connector?.tools).toHaveLength(1)
  const name = connector!.tools[0].name
  let registered = false, received = false, round = 0
  const server = createServer(async (req,res) => {
    if (req.method !== 'POST' || !req.url?.endsWith('/responses')) { res.writeHead(404).end(); return }
    let data = ''
    req.setEncoding('utf8')
    for await (const chunk of req) data += chunk
    const body = JSON.parse(data)
    registered ||= body.tools?.some((t:any)=>t.name===projectToolNamespace && t.tools?.some((f:any)=>f.name===name))
    received ||= JSON.stringify(body.input).includes('verified')
    const item = ++round === 1
      ? {id:'fc_1',type:'function_call',call_id:'call_1',name,namespace:projectToolNamespace,arguments:'{}',status:'completed'}
      : {id:'msg_2',type:'message',role:'assistant',phase:'final_answer',status:'completed',
          content:[{type:'output_text',text:'ok',annotations:[]}]}
    const response = {id:'resp_'+round,object:'response',status:'completed',output:[item]}
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
    for (const event of [
      {type:'response.created',response:{...response,status:'in_progress',output:[]}},
      {type:'response.output_item.added',output_index:0,item:{...item,status:'in_progress'}},
      {type:'response.output_item.done',output_index:0,item},
      {type:'response.completed',response},
    ]) res.write('event: '+event.type+'\ndata: '+JSON.stringify(event)+'\n\n')
    res.end()
  })
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done))
  const address = server.address()
  if (!address || typeof address==='string') throw Error('loopback')
  writeFileSync(join(root,'config.toml'),[
    'model_provider = "fixture"', 'model = "gpt-5.4"', 'check_for_update_on_startup = false',
    '[model_providers.fixture]', 'name = "fixture"', 'wire_api = "responses"',
    'base_url = "http://127.0.0.1:'+address.port+'/v1"', 'requires_openai_auth = false',
  ].join('\n'))
  const {SystemRoot,PATH,TEMP,TMP} = process.env
  const child = spawn(binary!,['app-server'], {cwd:root,windowsHide:true,
    env:{SystemRoot,PATH,TEMP,TMP,CODEX_HOME:root,USERPROFILE:root,HOME:root,APPDATA:root,LOCALAPPDATA:root}})
  child.stderr.resume()
  const rpc = new JsonRpcClient(line=>child.stdin.write(line+'\n'),child.stdout)
  child.on('error',e=>rpc.close(e))
  try {
    const session = new AppServerSession(rpc,resolve('src/assets/prompts/protocol.txt'))
    await test.step('初始化本机内核', () => session.initialize())
    session.connectors=connector
    const env={cwd:root,model:'gpt-5.4',providerId:'fixture',expertSkillRoots:[],knowledgeBaseLabel:''}
    const threadId = await test.step('注册项目命名空间', () => session.bindThread(env,null))
    await test.step('本机回环工具请求', () =>
      session.runTurn({threadId,cwd:root,model:env.model,messages:[],userText:'fixture',additionalContext:{}}))
    expect({registered,calls,received}).toEqual({registered:true,calls:['list_actions'],received:true})
    expect(await session.bindThread(env,threadId)).toBe(threadId)
  } finally {
    child.kill()
    server.closeAllConnections()
    server.close()
  }
})
