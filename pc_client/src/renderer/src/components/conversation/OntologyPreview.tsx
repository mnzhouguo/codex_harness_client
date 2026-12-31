import { chatConnectors } from '@shared/models/connectors'
import { useState } from 'react'
import { ChevronRight, FilePenLine } from 'lucide-react'
import { CopyButton } from './ReplyTools'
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
  const [expanded, expand] = useState<boolean>()
  const [pending, set] = useState(false),
    [message, tell] = useState('')
  const work = useAppStore((s) => s.work)
  const chat = useAppStore(s => s.conversations.find(c => c.id === conversationId))
  const id = item.text.slice(5, 41)
  let rows: Change[], details: any
  try {
    rows = JSON.parse(item.text.slice(item.text.indexOf('\n') + 1))
    details = JSON.parse(item.detail || '{}')
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object') || !details) throw Error()
  } catch {
    return <p role="status" className="turn-status">记录不完整，请重新预览</p>
  }
  const project = work.projects?.find(p => p.id === chat?.environment.project?.projectId)
  const available = chat && chatConnectors(work, chat).some(c => c.id === details.connector &&
    c.revision === details.revision && c.projectContext && c.enabled)
  const blocked = !project || !available || (details.project && details.project !== project.id)
  const label = (row: Change) => details.presentation?.labels?.[row.id] || row.after?.title || row.before?.title || row.kind
  const expired = !details.expires || details.expires < Date.now()
  const physical = details.input?.action === 'DropRetiredRequirementTables'
  async function submit(mode: string) {
    set(true)
    tell('')
    try {
      if (physical && !(await ask({
        title: '永久删除 oh_factory 的四张旧需求表',
        message: rows.map(label).join('\n') +
          '\n删除会影响所有项目，无法回滚。仅在确认其他程序、报表和定时任务均已停用这些表后继续。',
        action: '已核实无其他使用，永久删除',
        danger: true,
      }))) return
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
      if (mode === '确认执行' || physical) expand(undefined)
    } catch (e) {
      tell(e instanceof Error ? e.message : '未完成，请刷新重试')
    } finally {
      set(false)
    }
  }
  const open = expanded ?? !done
  return (
    <section className="ontology-preview activity" data-activity-text={[id, ...rows.map(label)].join('\n')}>
      <button className="activity-l1" type="button" aria-expanded={open} onClick={() => expand(!open)}>
        <FilePenLine size={16} strokeWidth={1.5} />
        {physical ? '数据库物理删除预览' : '项目变更预览'} · {rows.length} 项
        <span>{done ? '已提交' : expired ? '需重新预览' : blocked ? '需检查授权' : '待确认'}</span>
        <ChevronRight className="activity-chevron" size={14} strokeWidth={1.6} />
      </button>
      {open && (
        <div className="activity-steps">
          {rows.map((row) => (
            <details key={row.id}>
              <summary>{!row.after ? '删除' : !row.before ? '新增' : '调整'} · {label(row)}</summary>
              <pre className="activity-l3">{JSON.stringify(row, null, 2)}</pre>
            </details>
          ))}
          {details.presentation?.summary && <p>{details.presentation.summary}</p>}
          {!done && blocked && <p>原连接器已关闭、配置有变化或当前无权限，请检查授权后重新预览。</p>}
          <footer>
            <CopyButton label="复制预览编号" text={id} />
            {!done && !blocked && (
              <>
                {physical && expired && <p>请重新查询表依赖并生成预览。</p>}
                {details.input && !physical && (
                  <button disabled={busy || pending} onClick={() => submit('重新预览')}>重新预览</button>
                )}
                {!expired && (
                  <>
                    {!physical && <button disabled={busy || pending} onClick={() => submit('验证回滚')}>验证并回滚</button>}
                    <button className={physical ? 'ui-danger' : 'commit'} disabled={busy || pending}
                      onClick={() => submit(physical ? '确认物理删除' : '确认执行')}>
                      {physical ? '核对并永久删除' : '确认写入项目'}
                    </button>
                  </>
                )}
              </>
            )}
          </footer>
          {message && <p role="alert">{message}</p>}
        </div>
      )}
    </section>
  )
}
