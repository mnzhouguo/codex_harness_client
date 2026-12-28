import { serviceUrl } from '../../core/client_config'
import { LocalStore } from '../../core/local_store'
import type { WorkSnapshot } from '../../shared/models/project'
import { TeamClient, type WorkData } from '../project/team_client'

export type SessionStorage = Pick<typeof import('electron').safeStorage, 'encryptString' | 'decryptString'>

export class SessionService {
  private file?: LocalStore
  private cachedProjects = ''

  constructor(
    private storage?: SessionStorage,
    root?: string,
  ) {
    if (storage) this.file = LocalStore.open('employee-session.enc', root)
  }

  private read() {
    const saved = this.file?.read()
    if (saved && this.storage) return JSON.parse(this.storage.decryptString(Buffer.from(saved, 'base64')))
  }

  private write(value: object) {
    if (this.storage) this.file?.write(this.storage.encryptString(JSON.stringify(value)).toString('base64'))
  }

  restore(base: string) {
    try {
      const session = this.read()
      if (!session || serviceUrl(session.base, 'team') !== base) return
      const { space, token, me, account, people, projects = [] } = session
      if (!token || !me || !account || !Number.isSafeInteger(space) || space < 1) return
      const work: WorkSnapshot = { me, account, people, projects }
      this.cachedProjects = JSON.stringify(projects)
      return { client: new TeamClient(base, space, token), space: Number(space), work }
    } catch {
      console.warn('无法读取本机登录信息，请重新登录')
    }
  }

  async login(base: string, body: WorkData) {
    const client = new TeamClient(base)
    const { me, workspaceId, token } = await client.request({
      op: 'login',
      name: body.name,
      password: body.password,
      persistent: !!this.storage,
    })
    const work = await client.list()
    if (!work.account || work.me !== me) throw Error('账号信息加载失败，请重新登录')
    const space = Number(workspaceId)
    const people = work.people?.filter((p) => p.id === me)
    this.write({ base, space, token, me, account: work.account, people })
    this.cachedProjects = ''
    return { client, space, work }
  }

  rememberProjects(base: string, space: number, work: WorkSnapshot) {
    if (!this.file) return
    const projects = (work.projects ?? []).map(({ id, title, phase, owner, canManage, members }) => ({
      id,
      title,
      phase,
      owner,
      canManage,
      members,
    }))
    const cached = JSON.stringify(projects)
    if (cached === this.cachedProjects) return
    const session = this.read()
    if (!session || session.me !== work.me || session.space !== space || serviceUrl(session.base, 'team') !== base) return
    this.write({ ...session, projects })
    this.cachedProjects = cached
  }

  clear() {
    this.cachedProjects = ''
    this.file?.write('')
  }
}
