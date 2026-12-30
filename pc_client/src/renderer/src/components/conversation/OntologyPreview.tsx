import { chatConnectors } from '@shared/models/connectors'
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
  const id = item.text.slice(5, 41)
  let rows: Change[], details: any
  try {
    rows = JSON.parse(item.text.slice(item.text.indexOf('\n') + 1))
    details = JSON.parse(item.detail || '{}')
  } catch {
    return <p>记录不完整，请重新预览</p>
  }
  const project = work.projects?.find(p => p.id === chat?.environment.project?.projectId)
  const available = chat && chatConnectors(work, chat).some(c => c.id === details.connector &&
    c.revision === details.revision && c.projectContext && c.enabled)
  const blocked = !project || !available || (details.project && details.project !== project.id)
  const label = (row: Change) => details.presentation?.labels?.[row.id] || row.after?.title || row.before?.title || row.kind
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
            rows.map(label).join('、'),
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
        return (
          <details key={row.id}>
            <summary>
              {!row.after ? '删除' : !row.before ? '新增' : '调整'} · {label(row)}
            </summary>
            <pre>{JSON.stringify(row, null, 2)}</pre>
          </details>
        )
      })}
      {details.presentation?.summary && <p>{details.presentation.summary}</p>}
      <small>预览编号 {id}</small>
      {!done && blocked && <small>原连接器已关闭、配置有变化或当前无权限，请检查授权后重新预览。</small>}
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
