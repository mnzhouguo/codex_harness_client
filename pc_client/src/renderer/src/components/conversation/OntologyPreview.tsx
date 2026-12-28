import { useState } from 'react'
import type { TimelineItem } from '@shared/models/message'
import { ask } from '../AppDialog'
import { useAppStore } from '../../stores/app_store'
import './ontology-preview.css'
type Change = { kind: string; id: string; before: any; after: any }
export function OntologyPreview({
  item,
  conversationId,
  busy,
  done,
}: {
  item: TimelineItem
  conversationId: string
  busy: boolean
  done: boolean
}) {
  const [pending, set] = useState(false),
    [message, tell] = useState('')
  const work = useAppStore((s) => s.work)
  const chat = useAppStore(s => s.conversations.find(c => c.id === conversationId))
  const available = useAppStore(s => s.ontologyAvailable)
  const id = item.text.slice(5, 41)
  let rows: Change[], details: any
  try {
    rows = JSON.parse(item.text.slice(item.text.indexOf('\n') + 1))
    details = JSON.parse(item.detail || '{}')
  } catch {
    return <p>记录不完整，请重新预览</p>
  }
  const project = work.projects?.find(p => p.id === chat?.environment.project?.projectId)
  const blocked = !project || !available || chat?.ontologyOptOut || (details.project && details.project !== project.id)
  const name = (v: string) =>
    rows.find((r) => r.id === v)?.after?.title ||
    project?.plans?.find((p) => p.id === v)?.title ||
    project?.tasks?.find((p) => p.id === v)?.title ||
    work.people?.find((p) => p.id === v)?.fullName ||
    work.agents?.find((p) => p.id === v)?.role ||
    v ||
    '未分配'
  const expired = !details.expires || details.expires < Date.now()
  async function submit(mode: string) {
    set(true)
    tell('')
    try {
      if (
        mode === '确认执行' &&
        !(await ask({
          title: '确认写入当前项目',
          message:
            '将提交下列 ' +
            rows.length +
            ' 项变更，影响真实业务数据。\n' +
            rows.map((row) => row.after?.title || row.before?.title || row.kind).join('、'),
          action: '确认写入',
        }))
      )
        return
      await window.api.send(conversationId, mode + ' ' + id, [])
    } catch (e) {
      tell(e instanceof Error ? e.message : '未完成，请刷新重试')
    } finally {
      set(false)
    }
  }
  return (
    <section className="ontology-preview">
      <header>
        <strong>项目变更预览 · {rows.length} 项</strong>
        <span>{done ? '已提交' : expired ? '需重新预览' : '待确认'}</span>
      </header>
      {rows.map((row) => {
        const a = row.after ?? row.before
        return (
          <details key={row.id}>
            <summary>
              {!row.after ? '删除' : !row.before ? '新增' : '调整'} · {a.title || a.name || row.kind}{' '}
              {a.days ? ' · ' + a.days + ' 天' : ''} {a.assignee ? ' · ' + name(a.assignee) : ''}
            </summary>
            {row.kind === 'ExpertGrant' && (
              <p>仅向 {name(a.member)} 授权该项目专家，不新增工具和技能权限。</p>
            )}
            {a.requirements?.map((r: any) => (
              <p key={r.asset + ':' + r.paragraph}>
                需求来源　{project?.assets?.find((v) => v.id === r.asset)?.name || r.asset} · V{r.version} 第{' '}
                {r.paragraph} 段
              </p>
            ))}
            {a.plan && <p>所属计划　{name(a.plan)}</p>}
            {a.criteria && <p>验收　{a.criteria}</p>}
            {a.dependencies?.length > 0 && <p>依赖　{a.dependencies.map(name).join('、')}</p>}
            {a.experts && <p>专家　{a.experts.map(name).join('、') || '待匹配'}</p>}
            <pre>{JSON.stringify(row, null, 2)}</pre>
          </details>
        )
      })}
      {details.after && (
        <p>
          关键路径 {details.after.minimumDays} 天 · 资源冲突 {details.after.conflicts.length} 项
        </p>
      )}
      <small>预览编号 {id}</small>
      {!done && blocked && <small>项目未启用本体或当前无权限</small>}
      {!done && !blocked && (
        <footer>
          {details.input && (
            <button disabled={busy || pending} onClick={() => submit('重新预览')}>
              重新预览
            </button>
          )}
          {!expired && (
            <>
              <button disabled={busy || pending} onClick={() => submit('验证回滚')}>
                验证并回滚
              </button>
              <button className="commit" disabled={busy || pending} onClick={() => submit('确认执行')}>
                确认写入项目
              </button>
            </>
          )}
        </footer>
      )}
      {message && <p role="alert">{message}</p>}
    </section>
  )
}
