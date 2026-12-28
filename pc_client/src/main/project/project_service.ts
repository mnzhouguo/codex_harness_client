import { assetKey } from '../../shared/models/library'
import type { Project, WorkSnapshot } from '../../shared/models/project'
import type { SessionService } from '../account/session_service'
import type { SettingsService } from '../settings/settings_service'
import { ProjectAssetsStore } from './project_assets'
import type { TeamClient, WorkData } from './team_client'

export class ProjectService {
  work: WorkSnapshot = { projects: [] }
  private team?: TeamClient
  private workRevision = 0
  private assets = new Map<string, ProjectAssetsStore>()
  private personal?: ProjectAssetsStore
  private assetPoll?: NodeJS.Timeout
  private refreshing = false

  constructor(
    private settings: SettingsService,
    private sessions: SessionService,
    private assetRoot: string,
    private createAssetWorker: TeamClient['createAssetWorker'],
    private changed: () => void,
    private expired: () => void,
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
    if(!syncAssets)return
    this.assetPoll = setInterval(async () => {
      if (this.refreshing) return
      this.refreshing = true
      try {
        await this.refresh()
      } finally {
        this.refreshing = false
      }
    }, 15000)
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
        const writable = p.phase !== 'archived' && (p.canManage ?? p.owner === this.work.me) === true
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

  async ontologyTicket(project:string,thread:string,tool:string,previewId?:string){
    const team=this.team
    if(!team||this.settings.cloudBaseUrl.replace(/\/$/,'')!=='http://127.0.0.1:3780'||this.settings.cloudWorkspaceId!==1)throw Error('需要本机登录会话')
    const response=await team.request({op:'ontology_ticket',project,thread,tool,previewId})
    if(team!==this.team||!response.ticket)throw Error('会话已失效')
    return response.ticket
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
      this.work = work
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
