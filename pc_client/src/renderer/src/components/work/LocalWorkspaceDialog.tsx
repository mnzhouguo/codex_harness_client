import { useEffect, useState } from 'react'
import { projectOntology } from '@shared/models/project'
import { Network, Bot, BookOpen, Brain, FolderOpen, HardDrive, Plus, Wrench } from 'lucide-react'
import { directoryDefaults, directoryNames, localKinds,
  type Folder, type LocalAction, type LocalKind, type PathInput, type WorkspaceDetails,
} from '@shared/models/local_workspace'
import { useAppStore } from '../../stores/app_store'
import { AppDialog, ask } from '../AppDialog'
import './local-workspace.css'

const sections = [
  ['paths', '存储目录', HardDrive],
  ['ontology', '本体能力', Network],
  ['experts', '专家', Bot],
  ['skills', 'Skill', Wrench],
  ['rules', '项目规则', BookOpen],
  ['memory', '项目记忆', Brain],
] as const
const tips = {
  experts: '在对话框选择专家。可设置新对话默认使用的专家，企业专家仍需项目或任务授权。',
  skills: '在对话框输入 / 选择本机 Skill。仅引用 SKILL.md 中的文字。',
  rules: '启用后每轮自动附带。适合存放编写规范、术语约定与验收要求。',
  memory: '手动记录项目决策和背景。启用后每轮自动附带，可随时停用或删除。',
}
type Item = WorkspaceDetails['items'][number]
type Draft = Omit<Item, 'revision'> & { revision?: string }

export function LocalWorkspaceDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const work = useAppStore(s => s.work)
  const connection = useAppStore(s => s.ontology)
  const bridgeReady = !!connection?.bridgeUrl && !!connection.keyFile
  const project = work.projects?.find(p => p.id === id)
  const agents = work.agents?.filter(a => project?.experts?.some(e => e.id === a.id)) ?? []
  const [data, setData] = useState<WorkspaceDetails>()
  const [section, setSection] = useState<LocalKind | 'paths' | 'ontology'>('paths')
  const [paths, setPaths] = useState<PathInput>({})
  const [draft, edit] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [notice, inform] = useState('')

  async function update(action?: LocalAction) {
    fail('')
    inform('')
    setBusy(true)
    try {
      const next = await window.api.localWorkspace(id, action)
      setData(next)
      setPaths(next.overrides)
      edit(undefined)
      if (action) inform(action.op === 'reset' ? '已解除关联，文件仍保留在原位置' :
        action.op === 'delete' ? '已删除文件' : '已保存到本机')
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => { void update() }, [id])

  const change = (key: Folder, value: string) => {
    setPaths({ ...paths, [key]: value })
    inform('')
    fail('')
  }
  const defaults = directoryDefaults(paths.root?.trim() || data?.suggestedRoot || '', { ai: paths.ai })
  const hint = (key: Folder) => {
    const full = defaults[key]
    if (key === 'root') return '留空时在本机自动创建独立的项目文件夹'
    if (full.length < 56) return full
    if (key === 'cache' && paths.ai) return 'AI 能力目录 / cache'
    return '项目根目录 / ' + full.slice(defaults.root.length + 1).replaceAll('\\', ' / ')
  }
  const automatic = projectOntology(project, 'auto', connection?.connectorId)
  const denied = (project?.ontology?.enabled ?? project?.ontologyEnabled) === false
  const items = data?.items.filter(i => i.kind === section) ?? []
  const selected = data?.cloudExpert ? 'cloud:' + data.cloudExpert : data?.defaultExpert ? 'local:' + data.defaultExpert : ''
  const dirty = draft ? !data?.items.some(i => i.revision === draft.revision && i.name === draft.name &&
    i.kind === draft.kind && i.content === draft.content && i.enabled === draft.enabled) :
    data && JSON.stringify(paths) !== JSON.stringify(data.overrides)
  const discard = async () => !dirty || await ask({ title: '放弃未保存的修改？', action: '放弃修改', danger: true })
  const go = async (key: typeof section) => {
    if (!await discard()) return
    setSection(key)
    setPaths(data?.overrides ?? {})
    edit(undefined)
    fail('')
    inform('')
  }
  const savePaths = async () => {
    if (data?.configured && defaults.ai !== data.paths.ai && !await ask({
      title: '切换 AI 能力目录？', message: '原文件会保留。新目录中的能力需要重新确认并启用。', action: '切换目录',
    })) return
    await update({ op: 'configure', paths })
  }
  const remove = async (item: Draft) => {
    if (item.revision && await ask({ title: '删除「' + item.name + '」？', message: '将删除磁盘上的 Markdown 文件，无法撤销。', action: '删除文件', danger: true }))
      await update({ op: 'delete', kind: item.kind, name: item.name, revision: item.revision })
  }
  const reset = async () => {
    if (await ask({ title: '解除本地关联？', message: '清除本机目录设置及能力偏好，保留所有文件和历史对话。', action: '解除关联' }))
      await update({ op: 'reset' })
  }

  return (
    <AppDialog title="项目工作空间" className="local-workspace" busy={busy} onClose={async () => { if (await discard()) onClose() }}>
      <div className="local-body">
        <nav aria-label="工作空间设置">
          <strong title={project?.title}>{project?.title}</strong>
          {sections.map(([key, label, Icon]) =>
            <button key={key} aria-current={section === key ? 'page' : undefined} disabled={busy} onClick={() => void go(key)}>
              <Icon size={16} />{label}
              {key !== 'paths' && key !== 'ontology' && <span>{data?.items.filter(i => i.kind === key).length || ''}</span>}
            </button>
          )}
        </nav>
        <div className="ui-form" key={section + (draft ? 'edit' : '')}>
          {data && (section === 'paths' ? <>
            <small>仅用于本项目的新对话和任务。修改这里的路径不会改变个人默认工作目录。</small>
            {(Object.keys(directoryNames) as Folder[]).map(key =>
              <div className="local-path" key={key}>
                <label htmlFor={'local-' + key}>{directoryNames[key]}</label>
                <input id={'local-' + key} value={paths[key] ?? ''} disabled={busy} aria-label={directoryNames[key]}
                  title={paths[key] || defaults[key]} placeholder={hint(key)}
                  onChange={e => change(key, e.target.value)} />
                <button className="project-btn icon-only" title={'选择' + directoryNames[key]} disabled={busy}
                  onClick={async () => {
                    const value = await window.api.openDirectory()
                    if (value) change(key, value)
                  }}><FolderOpen size={16} /></button>
              </div>
            )}
            {!!data.missing.length && <small role="alert">无法读取 {data.missing.join('、')}。请恢复文件，或保存目录以移除已丢失文件的关联。</small>}
            <small>留空使用默认路径，保存时创建缺少的目录。历史对话沿用原工作目录。<br />设置仅对本机当前账号生效。相关路径和选用的内容会发送给当前模型。</small>
          </> : section === 'ontology' ? <>
            <h3>项目本体能力</h3>
            <small>查询项目计划、成员和风险，预览变更后再确认写入。仅影响本机当前账号的项目对话，任务对话保持原有权限。</small>
            {denied && <small>团队已停用此项目的本体能力。</small>}
            {([
              ['auto', '跟随项目配置', automatic ? '已获项目授权，将使用团队服务。' : '当前未启用。团队下发本体开关或授权连接器后自动启用。'],
              ['team', '使用团队服务', '使用当前登录身份。每次调用均由团队服务核验项目权限。'],
              ['bridge', '使用独立 MCP 服务', bridgeReady ? '使用本机已设置的独立服务，服务须支持此项目。' : '请先在「设置 → 账号与团队」填写独立服务地址和凭证文件。'],
              ['off', '关闭', '仅使用常规对话和文件工具。'],
            ] as const).map(([mode, label, desc]) =>
              <label className="ontology-choice" key={mode}>
                <input type="radio" name="ontology" checked={mode === (data.ontologyMode ?? 'auto')}
                  disabled={busy || (mode === 'bridge' && !bridgeReady) || (denied && (mode === 'team' || mode === 'bridge'))}
                  onChange={() => void update({ op: 'ontology', mode })} />
                <span><strong>{label}</strong><small>{desc}</small></span>
              </label>)}
            <small>选择后自动保存。对话输入框中可以临时切换回文件工具。</small>
          </> : !data.configured ? <>
            <h3>{localKinds[section]}</h3>
            <p>请先保存存储目录，再管理本项目的本地能力。</p>
            <button className="project-btn" onClick={() => void go('paths')}>设置存储目录</button>
          </> : <>
            <div className="local-line">
              <h3>{draft ? (draft.revision ? '编辑' : '新建') : '本地'}{localKinds[section]}</h3>
              {!draft && <button className="project-btn" disabled={busy} onClick={() => {
                edit({ name: '', kind: section, content: '', enabled: true })
                inform('')
                fail('')
              }}><Plus size={14} />{'新建' + localKinds[section]}</button>}
            </div>
            <small>{tips[section]} 使用时会将内容发送给当前模型，请勿填写凭证。</small>
            {draft ? <>
              <label>名称<input autoFocus disabled={busy || !!draft.revision} maxLength={60} value={draft.name}
                onChange={e => edit({ ...draft, name: e.target.value })} /></label>
              <label>内容<textarea rows={7} placeholder="支持 Markdown，最多 32 KB" disabled={busy} value={draft.content}
                onChange={e => edit({ ...draft, content: e.target.value })} /></label>
              <label className="local-check"><input type="checkbox" checked={draft.enabled} disabled={busy}
                onChange={e => edit({ ...draft, enabled: e.target.checked })} />在此项目中启用</label>
            </> : <>
              {section === 'experts' &&
                <label>新对话默认专家
                  <select value={selected} disabled={busy} onChange={e => {
                    const value = e.target.value
                    void update(value.startsWith('cloud:') ? { op: 'default', cloudExpert: value.slice(6) } :
                      { op: 'default', expert: value.slice(6) })
                  }}>
                    <option value="">不指定专家</option>
                    {items.filter(i => i.enabled).map(i => <option key={i.name} value={'local:' + i.name}>{i.name} · 本机</option>)}
                    {agents.map(a => <option key={a.id} value={'cloud:' + a.id}>{a.role} · 企业</option>)}
                  </select>
                </label>}
              <div>
                {items.map(i =>
                  <button key={i.name} className="local-item" disabled={busy} onClick={() => { edit(i); inform(''); fail('') }}>
                    <span>{i.name}</span><small>{i.enabled ? '已启用' : '未启用'}</small>编辑
                  </button>
                )}
                {!items.length && <p>暂无本地{localKinds[section]}</p>}
              </div>
              <small>存放于 {data.paths.ai}/{section}/{section === 'skills' ? '名称/SKILL.md' : '名称.md'}。外部新增或更改的文件需要打开并保存后启用。</small>
              {!!data.warnings.length && <small>已跳过无法读取的文件 {data.warnings.join('、')}</small>}
            </>}
          </>)}
          <div className="local-actions">
            {draft?.revision && <button className="danger-btn" disabled={busy} onClick={() => void remove(draft)}>删除</button>}
            {section === 'paths' && data?.configured && <button className="project-btn ghost" disabled={busy} onClick={() => void reset()}>解除关联</button>}
            <span role={error ? 'alert' : 'status'}>{error || notice}</span>
            {draft ? <>
              <button className="project-btn" disabled={busy} onClick={() => void go(section)}>取消</button>
              <button className="project-btn primary" disabled={busy || !draft.name.trim() || !draft.content.trim()}
                onClick={() => void update({ op: 'save', ...draft, name: draft.name.trim() })}>保存</button>
            </> : section === 'paths' && data ?
              <button className="project-btn primary" disabled={busy} onClick={() => void savePaths()}>保存目录</button> :
              <button className="project-btn" disabled={busy} onClick={onClose}>完成</button>}
          </div>
        </div>
      </div>
    </AppDialog>
  )
}
