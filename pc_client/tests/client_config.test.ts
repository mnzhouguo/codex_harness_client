import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'
import { config, serviceUrl } from '../src/core/client_config'
import { testProviders } from './fixtures/providers'
import { syncCodexHomeConfig } from '../src/core/llm_providers'
import { AppStore } from '../src/main/app_store'
import { chatConnectors } from '../src/shared/models/connectors'
import { SessionService } from '../src/main/account/session_service'
import { TeamClient } from '../src/main/project/team_client'
import { SettingsService } from '../src/main/settings/settings_service'

const roots: string[] = []
function temp() {
  const dir = mkdtempSync(join(tmpdir(), 'settings-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  vi.unstubAllGlobals()
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const safeStorage = {
  encryptString: (text: string) => Buffer.from(text).reverse(),
  decryptString: (buf: Buffer) => Buffer.from(buf).reverse().toString(),
}

it('imports legacy providers once, seals model and voice secrets and isolates browser and Flutter', () => {
  const storeRoot = temp()
  const legacy = join(storeRoot, config.storage.legacy)
  const provider = { ...testProviders()[1], baseUrl: 'https://gateway.example/v2', apiKey: 'secret-model' }
  const data = { activeProviderId: provider.id, llmProviders: [provider], doubaoAsrApiKey: 'secret-voice' }
  writeFileSync(legacy, JSON.stringify(data))
  const app = new AppStore({ storeRoot, safeStorage })
  app.load()
  const file = join(storeRoot, config.storage.desktop)
  expect(readFileSync(legacy, 'utf8')).toBe(JSON.stringify(data))
  expect(readFileSync(file, 'utf8')).not.toContain('secret-')
  expect(JSON.stringify(app.snapshot())).not.toContain('secret-')
  expect(JSON.parse(readFileSync(file, 'utf8')).encryptedKeys).toBeTruthy()
  app.settings.update({ webSearch: false })
  app.persist()
  writeFileSync(legacy, '{}')
  const next = new AppStore({ storeRoot, safeStorage })
  next.load()
  expect(next.settings.llmProviders[0]).toMatchObject(provider)
  expect(next.settings.doubaoAsrApiKey).toBe('secret-voice')
  expect(next.settings.webSearch).toBe(false)
  expect(next.chats.active()?.id).toBe(app.chats.active()?.id)
  const web = new AppStore({ storeRoot, browser: true })
  web.load()
  expect(web.settings.llmProviders.some(v => !!v.apiKey)).toBe(false)
  web.settings.update({ doubaoAsrApiKey: 'secret-browser' })
  web.persist()
  expect(readFileSync(join(storeRoot, config.storage.browser), 'utf8')).not.toContain('secret-')
})

it('discovers and activates a custom model and refuses to send the saved secret to a different URL', async () => {
  const settings = new SettingsService(safeStorage)
  const provider = { id: '', baseUrl: 'https://model.example/v1/', apiKey: 'test-key', name: '外部服务', defaultModel: '' }
  const request = vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'a' }, { id: 'a' }, 'b'] }))
  vi.stubGlobal('fetch', request)
  const models = await settings.probe(provider)
  expect(models).toEqual(['a', 'b'])
  expect(request).toHaveBeenCalledWith('https://model.example/v1/models', expect.objectContaining({
    headers: { authorization: 'Bearer test-key' }, redirect: 'error',
  }))
  settings.update({ provider: { ...provider, defaultModel: 'b', models }, activate: true })
  const restored = new SettingsService(safeStorage)
  restored.load(settings.serialize())
  const saved = restored.llmProviders.at(-1)!
  expect(saved.id).toBe(restored.activeProviderId)
  expect(restored.selectedModel).toBe('b')
  expect(saved.models).toEqual(models)
  const changed = { ...saved, baseUrl: 'https://other.example', apiKey: '••••••••' }
  await expect(restored.probe(changed)).rejects.toThrow('重新填写')
  expect(() => restored.update({ provider: { ...changed, apiKey: '' } })).toThrow('重新填写')
  expect(request).toHaveBeenCalledTimes(1)
})

it('keeps model and MCP address restrictions separate from the team deployment', () => {
  expect(() => serviceUrl('http://untrusted.example')).toThrow('HTTPS')
  expect(() => serviceUrl('https://a:b@team.example')).toThrow('登录信息')
  expect(serviceUrl('http://team.internal:3780/api/', 'team')).toBe('http://team.internal:3780/api')
})

it('uses only the deployment address in settings', () => {
  const settings = new SettingsService()
  const former = 'https://former.example'
  settings.load({ cloudBaseUrl: former })
  settings.update({ cloudBaseUrl: former })
  expect(settings.cloudBaseUrl).toBe(config.team.baseUrl)
  expect(settings.serialize()).not.toHaveProperty('cloudBaseUrl')
})

it.each(['http', 'https'])('uses deployed %s for login, projects and session recovery without protocol fallback', async protocol => {
  const root = temp()
  const sessions = new SessionService(safeStorage, root)
  const base = protocol + '://team.internal:3780/team'
  const project = { id: 'p', title: '内网项目', owner: 'employee' }
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ me: 'employee', token: 'sample', workspaceId: 41 }))
    .mockResolvedValueOnce(Response.json({ me: 'employee', account: { name: 'user' }, projects: [project] }))
    .mockResolvedValueOnce(Response.json({ me: 'employee', projects: [project] }))
  vi.stubGlobal('fetch', request)
  const { work, space } = await sessions.login(base, { name: 'user' })
  sessions.rememberProjects(base, space, work)
  const restart = new SessionService(safeStorage, root)
  expect(restart.restore(base.replace('team.internal', 'other.internal'))).toBeUndefined()
  expect(restart.restore(base.replace(protocol + ':', protocol === 'http' ? 'https:' : 'http:'))).toBeUndefined()
  const restored = restart.restore(base)
  expect(restored?.work.projects).toEqual([project])
  await restored!.client.list()
  expect(request).toHaveBeenCalledTimes(3)
  for (const [url, options] of request.mock.calls) {
    expect(url).toBe(base + config.team.route)
    expect(options.redirect).toBe('error')
  }
})

it('binds the independent service to its own credential and persists the connection', () => {
  const settings = new SettingsService()
  settings.update({ ontology: { ...settings.ontology, bridgeUrl: 'https://origin.example', keyFile: join(temp(), 'first.key') } })
  const changed = { ...settings.ontology, bridgeUrl: 'https://mcp.example' }
  expect(() => settings.update({ ontology: changed })).toThrow('凭证')
  const ontology = { ...changed, keyFile: join(temp(), 'mcp.key'), jobs: true }
  settings.update({ ontology })
  const restored = new SettingsService()
  restored.load(settings.serialize())
  expect(restored.ontology).toEqual(ontology)
})

it('follows project authorization, checks membership again and isolates project, user, workspace and task', async () => {
  const app = new AppStore({ storeRoot: temp() })
  app.load()
  const base = config.team.baseUrl
  const me = 'employee'
  const project = { id: 'random', title: '新项目', members: [me], connectors: ['graph'] }
  const other = { id: 'second', title: '另一个项目', members: [me] }
  const work = { me, projects: [project, other], catalog: { skills: {}, connectors: {
    graph: { name: 'Graph', kind: 'mcp', revision: 4, autoEnable: true, ready: true },
  } } }
  const client = new TeamClient(base, 42)
  const request = vi.spyOn(client, 'request').mockResolvedValue({ result: { ok: true } })
  app.settings.cloudWorkspaceId = 42
  await app.projects.attach(client, work, true, false)
  const a = app.chats.createConversation(project.id)
  const b = app.chats.createConversation(other.id)
  const [connector] = chatConnectors(work, a)
  expect(connector.enabled).toBe(true)
  expect(chatConnectors(work, b)).toEqual([])
  expect(chatConnectors(work, { ...a, ownerId: 'other' })).toEqual([])
  expect(chatConnectors(work, { ...a, connectorChoices: { graph: false } })[0].enabled).toBe(false)
  expect(chatConnectors(work, { ...a, environment: { ...a.environment, project: { ...a.environment.project!, taskId: 'missing' } } })).toEqual([])
  await app.projects.connectorRequest(a, connector, 'query_objects', {})
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ op: 'project_mcp', connector: 'graph',
    revision: 4, project: project.id, thread: a.id, tool: 'query_objects' }))
  await expect(app.projects.connectorRequest({ ...a, workspaceId: 2 }, connector)).rejects.toThrow()
  project.connectors = []
  await expect(app.projects.connectorRequest(a, connector)).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(1)
})

it('binds only a new personal draft to the chosen authorized project, retaining its id and model', async () => {
  const app = new AppStore({ storeRoot: temp() })
  app.load()
  const me = 'employee'
  const project = { id: 'p', title: '研发项目', members: [me], connectors: ['graph'] }
  const work = { me, projects: [project, { ...project, id: 'other', connectors: [] }],
    catalog: { skills: {}, connectors: {
      graph: { name: '本体', kind: 'mcp', revision: 1, ready: true, autoEnable: false },
    } } }
  await app.projects.attach(new TeamClient(config.team.baseUrl, 1), work, true, false)
  const draft = app.chats.createConversation()
  draft.environment.model = 'draft-model'
  draft.environment.providerId = 'draft-provider'
  draft.openFilePath = 'personal.md'
  const choose = { conversationId: draft.id, connector: 'graph', enabled: true, connectorProject: 'p' }
  expect(() => app.chats.update({ ...choose, connectorProject: 'other' })).toThrow('连接器不可用')
  expect(draft.environment.project).toBeUndefined()
  app.chats.update(choose)
  expect(app.chats.active()).toBe(draft)
  expect(draft.environment).toMatchObject({ model: 'draft-model', project: { projectId: 'p' } })
  expect(draft.openFilePath).toBeUndefined()
  expect(chatConnectors(work, draft)[0].enabled).toBe(true)
  expect(() => app.chats.update(choose)).toThrow('连接器不可用')
  const ongoing = app.chats.createConversation()
  ongoing.messages.push({ kind: 'userText', text: 'test', id: 'msg' } as typeof ongoing.messages[number])
  expect(() => app.chats.update({ ...choose, conversationId: ongoing.id })).toThrow('连接器不可用')
  expect(ongoing.environment.project).toBeUndefined()
  await app.dispose()
})

it('updates owned TOML settings without removing custom providers, features, user trust or tuning', () => {
  const homePath = temp()
  const path = join(homePath, 'config.toml')
  const p = testProviders()[0]
  const contents = [
    'model = "previous"', 'custom = 4', '[features]', 'unrelated = true', 'standalone_web_search = true',
    '[model_providers.' + p.id + ']', 'request_max_retries = 8', '[model_providers.external]', 'name = "external"',
    '[projects."manual"]', 'trust_level = "trusted"',
  ]
  writeFileSync(path, contents.join('\n'))
  const sync = () => syncCodexHomeConfig({ homePath, providers: [p], codexProvider: p, webSearch: false })
  sync()
  const result = readFileSync(path, 'utf8')
  expect(result).toContain('web_search = "disabled"')
  expect(result).toContain('standalone_web_search = false')
  for (const i of [1, 3, 6, 7, 8, 9, 10]) expect(result).toContain(contents[i])
  sync()
  expect(readFileSync(path, 'utf8')).toBe(result)
})

it('ships no model, personal default, account, or independent connection in deployment settings', () => {
  expect(config).not.toHaveProperty('models')
  expect(config.team.baseUrl).toBeTruthy()
  for (const field of ['bridgeUrl', 'keyFile', 'jobs', 'connectorId'])
    expect(config.ontology).not.toHaveProperty(field)
  const settings = new SettingsService()
  settings.load({})
  expect(settings.llmProviders).toEqual([])
  expect(settings.cloudBaseUrl).toBe(config.team.baseUrl)
  expect(settings.activeProviderId).toBe('')
  expect(settings.selectedModel).toBe('')
  expect(settings.ontology).toEqual({ bridgeUrl: '', keyFile: '', jobs: false })
  expect(() => settings.update({ ontology: { ...settings.ontology, jobs: true } })).toThrow('服务地址')
})

it('uses the first saved provider and never injects providers on restart', async () => {
  const settings = new SettingsService(safeStorage)
  const provider = { id: '', name: '研发服务', baseUrl: 'https://example.test/v1', apiKey: 'example',
    defaultModel: 'one', catalogPath: 'services/catalog' }
  const request = vi.fn().mockResolvedValue(Response.json({ data: ['one'] }))
  vi.stubGlobal('fetch', request)
  await settings.probe(provider)
  expect(request.mock.calls[0][0]).toBe('https://example.test/v1/services/catalog')
  await expect(settings.probe({ ...provider, catalogPath: 'https://wrong.example' })).rejects.toThrow('相对路径')
  settings.update({ provider })
  const first = settings.activeProviderId
  expect(first).toBeTruthy()
  settings.update({ provider: { ...provider, name: '个人', defaultModel: 'two' } })
  const restored = new SettingsService(safeStorage)
  restored.load(settings.serialize())
  expect(restored.llmProviders.map(p => p.name)).toEqual(['研发服务', '个人'])
  expect(restored.activeProviderId).toBe(first)
  expect(restored.selectedModel).toBe('one')
  expect(restored.llmProviders[0].catalogPath).toBe('services/catalog')
  restored.load({ ...settings.serialize(), activeProviderId: 'missing' })
  expect(restored.activeProviderId).toBe('')
  expect(restored.selectedModel).toBe('')
})

it('respects a deployment restriction without replacing the stored user preference', () => {
  const before = config.policy.allowWebSearch
  try {
    const settings = new SettingsService()
    settings.update({ webSearch: true })
    config.policy.allowWebSearch = false
    expect(settings.webSearch).toBe(false)
    settings.update({ webSearch: false })
    expect(settings.serialize().webSearch).toBe(true)
    config.policy.allowWebSearch = true
    expect(settings.webSearch).toBe(true)
  } finally {
    config.policy.allowWebSearch = before
  }
})

it('never substitutes environment credentials after a user clears speech settings', () => {
  vi.stubEnv('DOUBAO_ASR_API_KEY', 'ignored')
  try {
    const settings = new SettingsService(safeStorage)
    settings.update({ doubaoAsrApiKey: 'voice' })
    settings.update({ doubaoAsrApiKey: '' })
    expect(settings.doubaoAsrApiKey).toBe('')
    expect(settings.serialize().encryptedKeys).toBeUndefined()
  } finally {
    vi.unstubAllEnvs()
  }
})
