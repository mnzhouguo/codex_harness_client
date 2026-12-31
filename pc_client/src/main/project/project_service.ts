import { saveRoomFile } from './room_file'
import { projectKey, type LocalProjects } from '../workspace/local_project'
import { canManageProject, planStages } from '../../shared/models/project'
import type { Conversation } from '../../shared/models/conversation'
import { isProjectMember } from './team_client'
import { chatConnectors, type ChatConnector } from '../../shared/models/connectors'
import { config } from '../../core/client_config'
import { assetKey } from '../../shared/models/library'
import type { Project, WorkSnapshot } from '../../shared/models/project'
import type { SessionService } from '../account/session_service'
import type { SettingsService } from '../settings/settings_service'
import { ProjectAssetsStore } from './project_assets'
import { saveProjectTask, submitForm } from './project_task'
import type { TeamClient, WorkData } from './team_client'

function planCommand(work: WorkSnapshot, body: WorkData) {
  const p = work.projects?.find(item => item.id === body.project)
  if (!p || !isProjectMember(p, work.me) || !canManageProject(p, work.me))
    throw Error('当前项目不允许修改目标计划')
  if (work.error) throw Error('请先刷新项目，确认云端目标计划已加载')
  const { op, id, rev, title, stage, description = '', assignee, due } = body
  const command: WorkData = { op, project: p.id }
  if (op === 'delete_plan' || id !== undefined || rev !== undefined) {
    const plan = p.plans?.find(item => item.id === id)
    if (!plan || !Number.isSafeInteger(rev) || rev !== plan.rev) throw Error('目标计划已变化，请刷新后重新查看')
    Object.assign(command, { id, rev })
  }
  if (op === 'delete_plan') return command
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 80) throw Error('目标计划名称需为 1 至 80 个字')
  if (typeof description !== 'string' || description.length > 2000) throw Error('目标计划说明不能超过 2000 个字')
  if (typeof stage !== 'string' || !Object.hasOwn(planStages, stage)) throw Error('目标计划状态无效')
  if (assignee && (typeof assignee !== 'string' || !p.members?.includes(assignee) ||
      work.people?.some(person => person.id === assignee && person.disabled))) throw Error('请选择有效的项目成员')
  if (due && (typeof due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(due))) throw Error('截止日期无效')
  return { ...command, title: title.trim(), stage, description: description.trim(), assignee: assignee || null, due: due || null }
}

export class ProjectService {
  work: WorkSnapshot = { projects: [] }
  private team?: TeamClient
  private workRevision = 0
  private assets = new Map<string, ProjectAssetsStore>()
  private personal?: ProjectAssetsStore
  private assetPoll?: NodeJS.Timeout
  private refreshing = false
  private stopRooms?: () => void

  private watchRooms(client: TeamClient) {
    if (!this.work.roomProtocol || this.stopRooms) return
    this.stopRooms = client.watchRooms(connected => {
      if (this.team !== client) return
      this.work.roomConnected = connected
      this.work.roomSignal = (this.work.roomSignal ?? 0) + 1
      this.changed()
    })
  }

  constructor(
    private settings: SettingsService,
    private sessions: SessionService,
    private assetRoot: string,
    private createAssetWorker: TeamClient['createAssetWorker'],
    private changed: () => void,
    private expired: () => void,
    private local: LocalProjects,
  ) {}

  get scope() {
    return JSON.stringify([this.settings.cloudBaseUrl, this.settings.cloudWorkspaceId, this.work.me])
  }

  get personalAssets() {
    if (this.personal) return { ...this.personal.snapshot(), ...this.personal.marks() }
  }

  visit(key: string) {
    void this.personal?.visit(key).catch((e) => console.warn('记录访问时间失败', e))
  }

  async attach(client: TeamClient, work: WorkSnapshot, offline = false, syncAssets = true) {
    if (this.team) this.close()
    this.work = work
    this.team = client
    client.createAssetWorker = this.createAssetWorker
    client.onExpired = () => {
      if (this.team !== client) return
      this.close()
      this.work.error = '登录已失效，请重新登录'
      this.expired()
    }
    this.watchRooms(client)
    if(!syncAssets)return
    this.assetPoll = setInterval(async () => {
      if (this.refreshing) return
      this.refreshing = true
      try {
        await this.refresh()
      } finally {
        this.refreshing = false
      }
    }, config.team.refreshMs)
    this.assetPoll.unref()
    this.personal = new ProjectAssetsStore(this.assetRoot, this.scope, null, null, this.changed)
    await Promise.all([
      this.personal.update(true),
      this.bindAssets(client, work.projects ?? [], offline ? undefined : new Map()),
    ])
    if (this.team !== client) return
    if (!offline) this.rememberProjects()
  }

  private rememberProjects() {
    try {
      this.sessions.rememberProjects(this.settings.cloudBaseUrl, this.settings.cloudWorkspaceId, this.work)
    } catch {
      this.work.error = '无法更新本机项目清单'
    }
  }

  private async bindAssets(client: TeamClient, projects: Project[], generations?: Map<string, number>) {
    const ids = new Set(projects.map((p) => String(p.id)))
    for (const [id, store] of this.assets) {
      if (ids.has(id)) continue
      store.close()
      this.assets.delete(id)
    }
    const scope = this.scope
    await Promise.all(
      projects.map(async (p) => {
        const id = String(p.id)
        const remote = generations ? p.assets : undefined
        let store = this.assets.get(id)
        if (!store) {
          store = new ProjectAssetsStore(
            this.assetRoot,
            scope,
            id,
            (body, file) => client.transferAsset(body, file),
            () => {
              if (this.assets.get(id) !== store) return
              const current = this.work.projects?.find((item) => item.id === id)
              if (current) {
                Object.assign(current, store!.snapshot())
                this.changed()
              }
            },
          )
          this.assets.set(id, store)
        }
        const writable = canManageProject(p, this.work.me)
        Object.assign(p, store.snapshot())
        try {
          await store.update(writable, remote, generations?.get(id))
          Object.assign(p, store.snapshot())
        } catch (e) {
          p.assetStatus = '本机目录更新失败：' + String(e)
        }
      }),
    )
  }

  async connectorRequest(chat: Conversation, connection: ChatConnector, tool?: string,
    input?: Record<string, unknown>, confirmed = false, previewId?: string) {
    const client = this.team
    const { project, expertEmployeeId } = chat.environment
    const valid = () => client === this.team && chat.origin === this.settings.cloudBaseUrl &&
      chat.workspaceId === this.settings.cloudWorkspaceId && chat.environment.expertEmployeeId === expertEmployeeId &&
      chatConnectors(this.work, chat).some(c => c.id === connection.id && c.enabled && c.revision === connection.revision)
    if (!client || !project || !valid()) throw Error('连接器授权已变化，请刷新项目')
    const result = await client.request({
      op: 'project_mcp', project: project.projectId, thread: chat.id, task: project.taskId,
      expert: expertEmployeeId, connector: connection.id, revision: connection.revision, tool, input, confirmed, previewId,
    })
    if (!valid()) throw Error('连接器会话已变化')
    return result as { tools: any[]; result: any }
  }

  async chatResources(chat: Conversation, ids: string[]) {
    const client = this.team
    const { project, expertEmployeeId } = chat.environment
    if (!client || !project || this.work.me !== chat.ownerId || chat.origin !== this.settings.cloudBaseUrl ||
        chat.workspaceId !== this.settings.cloudWorkspaceId) throw Error('项目身份已变化')
    const result = await client.request({
      op: 'chat_resources', project: project.projectId, task: project.taskId, expert: expertEmployeeId, skills: ids,
    })
    if (this.team !== client || this.work.me !== chat.ownerId || chat.environment.expertEmployeeId !== expertEmployeeId)
      throw Error('对话身份已变化，请重新选择')
    const skills = result.skills
    if (!Array.isArray(skills) || skills.length !== ids.length ||
        !skills.every((s, i) => s?.id === ids[i] && typeof s.name === 'string' && typeof s.content === 'string' && s.content.trim()))
      throw Error('无法加载已授权的技能，请刷新项目')
    return {
      systemPrompt: typeof result.systemPrompt === 'string' ? result.systemPrompt : undefined,
      skills: skills as { id: string; name: string; content: string }[],
    }
  }

  async currentWork() {
    const client = this.team
    if (!client) throw Error('请登录后再访问项目')
    const work = await client.list()
    if (client !== this.team || work.me !== this.work.me) throw Error('员工身份已变化')
    return work
  }

  async refresh(): Promise<WorkSnapshot> {
    if (!this.team) return this.work
    const rev = ++this.workRevision
    const client = this.team
    const generations = new Map(Array.from(this.assets, ([id, store]) => [id, store.generation]))
    try {
      const work = await this.currentWork()
      if (rev !== this.workRevision) return this.work
      this.work = { ...work, roomSignal: this.work.roomSignal, roomConnected: this.work.roomConnected }
      this.watchRooms(client)
      await this.bindAssets(client, work.projects ?? [], generations)
      if (rev !== this.workRevision) return this.work
      this.rememberProjects()
    } catch (e) {
      if (rev !== this.workRevision) return this.work
      this.work = { ...this.work, error: String(e) }
    }
    this.changed()
    return this.work
  }

  async request(body: WorkData) {
    if (!this.team) throw Error('请先登录员工账号')
    if (typeof body.op === 'string' && body.op.startsWith('room_')) {
      const client = this.team
      if (body.scope !== this.scope) throw Error('员工身份已变化')
      const download = body.op === 'room_download'
      const result = await client.request(download ? { ...body, op: 'room_file' } : body)
      if (client !== this.team) throw Error('员工身份已变化')
      if (download) {
        const key = projectKey(this.settings.cloudBaseUrl, this.settings.cloudWorkspaceId, this.work.me!, String(body.project))
        return { path: await saveRoomFile(this.local.roomDirectory(key), result.name, result.data) }
      }
      return result
    }
    if (body.op === 'save_task' || body.op === 'save_plan' || body.op === 'delete_plan') {
      const client = this.team
      const command = body.op === 'save_task' ? null : planCommand(this.work, body)
      try {
        const { ontology } = this.settings
        const projectId = String(body.project)
        const connection = () => {
          const project = this.work.projects?.find(p => p.id === projectId)
          const managed = project?.connectors?.filter(id => this.work.catalog?.connectors?.[id]?.projectContext) ?? []
          if (managed.length > 1) throw Error('项目有多个业务连接器，请先在云端明确项目授权')
          if (!managed.length) return
          const ready = managed.flatMap(id => {
            const item = this.work.catalog?.connectors?.[id]
            return item?.projectContext && item.ready && item.revision ? [{ id, revision: item.revision }] : []
          })[0]
          if (!ready) throw Error('项目连接器未就绪，请检查云端配置')
          return ready
        }
        const connector = connection()
        const valid = () => client === this.team && connection()?.id === connector?.id &&
          connection()?.revision === connector?.revision && this.work.projects?.some(p =>
            p.id === projectId && p.phase !== 'archived' && (p.ontology?.enabled ?? p.ontologyEnabled) !== false) === true &&
          (!!connector || (ontology.bridgeUrl === this.settings.bridgeUrl && ontology.keyFile === this.settings.keyFile))
        const bridge = connector ? { ...ontology, connector } : ontology
        if (!command) return await saveProjectTask(client, this.work, body, valid, bridge)
        const { op, project, rev, ...record } = command
        return await submitForm(client, String(project), String(op), record, rev, valid, bridge)
      } finally {
        // 写入成功或版本冲突后均回读云端，保留服务端分配的 ID 和版本。
        if (client === this.team) await this.refresh()
      }
    }
    if (body.op === 'create') {
      const { title, goal } = body
      if (typeof title !== 'string' || !title.trim() || typeof goal !== 'string' || !goal.trim())
        throw Error('请输入项目名称和目标')
      const result = await this.team.request({ op: 'create', title: title.trim(), goal: goal.trim() })
      await this.refresh()
      return result
    }
    if (typeof body.op !== 'string' || !body.op.startsWith('asset_')) throw Error('不支持的项目操作')
    const project = this.work.projects?.find((p) => p.id === body.project)
    if (body.project !== null && !project) throw Error('项目不存在或你已不在项目中')
    const store = project ? this.assets.get(project.id) : this.personal
    const personal = this.personal
    if (!store) throw Error('项目资产不可用')
    if (project && body.op === 'asset_refresh') {
      Object.assign(project, store.snapshot())
      this.changed()
      void this.refresh()
      return { ok: true }
    }
    const result = await store.run(body)
    if (body.op === 'asset_read' && personal === this.personal)
      this.visit(assetKey(project?.id ?? null, String(body.id)))
    return result
  }

  logout() {
    void this.team?.request({ op: 'logout' }).catch(() => {})
    this.close()
  }

  close() {
    this.stopRooms?.()
    this.stopRooms = undefined
    this.team?.stopAssetWorker()
    clearInterval(this.assetPoll)
    for (const store of this.assets.values()) store.close()
    this.assets.clear()
    this.personal?.close()
    this.personal = undefined
    this.workRevision++
    this.team = undefined
    this.work = { projects: [] }
  }
}
