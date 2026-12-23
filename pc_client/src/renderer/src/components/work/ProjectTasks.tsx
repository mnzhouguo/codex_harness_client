import { ask, requestText } from '../AppDialog'
import { useEffect, useState, type FormEvent } from 'react'
import { Phase } from './Phase'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Download, MessageSquarePlus } from 'lucide-react'
import { useAppStore } from '../../stores/app_store'
import type { Project } from './ProjectDetails'

export const verdict: Record<string, string> = { pass: '通过', fail: '不通过', missing: '缺证' }

export function ProjectTasks({
  project: p,
  startChat,
  person,
}: {
  project: Project
  startChat: (task: string) => void
  person: (id: string) => string
}) {
  const me = useAppStore((s) => s.work.me)
  const navigate = useNavigate()
  const chats = useAppStore((s) => s.conversations).filter(
    (c) => !c.archived && c.environment.project?.projectId === p.id,
  )
  const runs = useAppStore((s) => s.runStates)
  const [busy, pending] = useState(false)
  const [message, show] = useState('')
  const [issue, fail] = useState('')
  useEffect(() => {
    if (!issue && !message) return
    const root = document.querySelector('.project-execution')
    root?.querySelector('[role="alert"],[role="status"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [issue, message])
  const [selection, select] = useState<{ filename: string; digest: string; size: number; rev: number }>()
  const [params] = useSearchParams()
  const focusId = params.get('task')
  useEffect(() => {
    if (!focusId) return
    const el = document.getElementById('task-' + focusId)
    el?.focus({ preventScroll: true })
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [focusId])
  const current = p.phase
  const kind = current === 'share' ? 'build' : 'evidence'
  const build = p.files.find((f) => f.kind === 'build')
  const tester = p.tester === me && current === 'test'
  const owner = p.canManage ?? p.owner === me
  const dev = p.developer === me
  const next: Record<string, string> = {
    ready: dev ? '选择可信工程，授权 Agent 修改代码并构建。' : '等待 ' + person(p.developer) + ' 选择工程。',
    pending: owner ? '核对目标与分工后确认开工。' : '等待项目管理员确认开工。',
    paused: owner ? '请决定是否继续执行。' : '等待项目管理员决定是否继续。',
    failed: '请开发人员查看执行记录，排除故障后由负责人重新授权。',
    interrupted: '执行已中断，请核对本地结果后再授权。',
    running: '开发端正在执行，打开项目对话可查看进度。',
    share: dev ? '请在交付记录中核对安装包及接收人。' : '等待 ' + person(p.developer) + ' 确认共享送测包。',
    test: tester
      ? '下载当前送测包，完成真机验证并逐项记录。'
      : '等待 ' + person(p.tester) + ' 提交真机记录。',
    review: owner ? '请核对本次送测版本与逐项结论，决定验收或退回。' : '等待项目管理员最终验收。',
    done: '项目已验收，可查看交付记录和验证结论。',
  }
  async function act(op: string, args: Record<string, unknown> = {}) {
    pending(true)
    show('')
    fail('')
    if (op === 'inspect') select(undefined)
    try {
      const result = (await window.api.workRequest({ op, project: p.id, rev: p.rev, ...args })) as {
        path?: string
        filename: string
        digest: string
        size: number
        message?: string
      }
      if (op === 'inspect') select({ ...result, rev: p.rev })
      if (op === 'upload' || op === 'discard') select(undefined)
      if (result.path) show('已核对版本，文件保存至 ' + result.path)
      if (result.message) show(result.message)
    } catch (e) {
      if (op === 'upload') select(undefined)
      fail(String(e))
    } finally {
      pending(false)
    }
  }
  function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    void act('verify', {
      ...Object.fromEntries(fields),
      build: build?.id,
      results: p.criteria.map((_, i) => fields.get('c' + i)),
    })
  }

  const latest = p.events.find((e) => e.op === 'verify')
  return (
    <div className="project-execution">
      {issue && <p role="alert">{issue}</p>}
      {message && <p role="status">{message}</p>}
      <section>
        <header>
          <h2>阶段任务</h2>
          <small>
            {p.events.find((e) => e.detail.planner)?.detail.planner === 'model' ? '模型规划' : '适配模板'} ·{' '}
            {p.approved ? '项目预授权' : '人工确认'}
          </small>
        </header>
        {p.tasks.map((t, i) => (
          <article
            key={t.id}
            tabIndex={-1}
            id={'task-' + t.id}
            aria-current={focusId === t.id ? 'true' : undefined}
          >
            <span className="step-no">{t.status === 'done' ? <Check size={16} /> : i + 1}</span>
            <div>
              <strong>{t.title}</strong>
              <small>
                {person(t.assignee)}
                {t.assignee === me ? '（我）' : ''}
              </small>
            </div>
            <Phase value={t.status} />
            {t.assignee === me && current !== 'archived' && !!p.capabilityVersion && (
              <button onClick={() => startChat(t.id)}>
                <MessageSquarePlus size={15} /> 发起任务对话
              </button>
            )}
          </article>
        ))}
        <footer className="plan-next">
          <span>
            {current === 'archived'
              ? '项目已归档'
              : p.capabilityVersion || ['test', 'review', 'done', 'share'].includes(current)
                ? next[current]
                : '项目能力已停用，请联系负责人重新启用。'}
          </span>
          {((dev && current === 'share') || tester || (owner && current === 'review')) && (
            <button
              className="ink-btn"
              onClick={() =>
                document
                  .getElementById(current === 'review' ? 'criteria' : 'artifacts')
                  ?.scrollIntoView({ block: 'start' })
              }
            >
              {current === 'review' ? '查看验收标准' : '查看交付记录'}
            </button>
          )}
          {owner &&
            !!p.capabilityVersion &&
            ['pending', 'paused', 'failed', 'interrupted'].includes(current) && (
              <button className="ink-btn" disabled={busy} onClick={() => act('authorize')}>
                确认并授权执行
              </button>
            )}
          {dev && !!p.capabilityVersion && current === 'ready' && (
            <button
              className="ink-btn"
              disabled={busy}
              onClick={async () => {
                const path = await window.api.openDirectory()
                if (
                  path &&
                  (await ask({
                    title: '授权适配 Agent 执行？',
                    message: '允许在以下工程中修改代码并构建。文件仍需手动共享。\n' + path,
                    action: '授权并执行',
                  }))
                )
                  void act('execute', { path })
              }}
            >
              选择工程并执行
            </button>
          )}
        </footer>
      </section>
      {chats.length > 0 && (
        <section>
          <h2>我的项目对话</h2>
          {chats.map((c) => (
            <article key={c.id}>
              <div>
                <strong>{c.title}</strong>
                <small>
                  {c.environment.project?.taskTitle || '项目'} ·{' '}
                  {runs?.[c.id] || new Date(c.updatedAt).toLocaleString()}
                </small>
              </div>
              <button
                onClick={async () => {
                  try {
                    await window.api.selectConversation(c.id)
                    navigate('/')
                  } catch (e) {
                    fail(String(e))
                  }
                }}
              >
                打开对话
              </button>
            </article>
          ))}
        </section>
      )}
      <section id="criteria">
        <h2>验收标准</h2>
        <form key={build?.id} onSubmit={verify}>
          {p.criteria.map((criterion, i) => (
            <article key={i}>
              <span className="step-no">{i + 1}</span>
              <div>{criterion}</div>
              {tester ? (
                <select aria-label={criterion + ' 验证结果'} required name={'c' + i} defaultValue="">
                  <option value="" disabled>
                    请选择
                  </option>
                  {Object.entries(verdict).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              ) : (
                <small>
                  {['review', 'done'].includes(current)
                    ? verdict[latest?.detail.results?.[i] ?? '']
                    : '待核验'}
                </small>
              )}
            </article>
          ))}
          {tester && (
            <div className="team-panel">
              <div className="team-grid">
                <label>
                  设备型号
                  <input name="device" required maxLength={80} placeholder="请输入型号" />
                </label>
                <label>
                  系统版本
                  <input name="system" maxLength={80} required placeholder="请输入版本号" />
                </label>
              </div>
              <label>
                验证记录
                <textarea
                  name="report"
                  rows={3}
                  maxLength={3000}
                  placeholder="验证现象、复现步骤或缺少的证据"
                  required
                />
              </label>
              <label className="inline-check">
                <input required type="checkbox" />
                已在真机安装并核对版本 {build?.digest.slice(0, 12)}
              </label>
              <button className="ink-btn" disabled={busy}>
                提交真机记录
              </button>
            </div>
          )}
        </form>
        {current === 'review' && owner && (
          <footer>
            <button
              disabled={busy}
              onClick={async () => {
                const reason = await requestText({
                  title: '退回整改',
                  placeholder: '请说明需要整改的内容',
                  action: '确认退回',
                })
                if (reason) void act('return', { reason })
              }}
            >
              退回整改
            </button>
            <button className="ink-btn" disabled={busy} onClick={() => act('accept')}>
              确认最终验收
            </button>
          </footer>
        )}
      </section>
      <section id="artifacts">
        <h2>交付记录</h2>
        {!p.files.length && <p>文件由本地员工确认后共享给项目成员。</p>}
        {p.files.map((f) => (
          <article key={f.id}>
            <div>
              {f.filename}
              <small>
                {f.digest.slice(0, 12)} ·{' '}
                {f.id === build?.id && ['test', 'review', 'done'].includes(p.phase)
                  ? '当前送测版本'
                  : f.kind === 'build'
                    ? '历史版本'
                    : '测试证据'}
              </small>
            </div>
            <button disabled={busy} onClick={() => act('download', f)}>
              <Download size={16} />
              下载
            </button>
          </article>
        ))}
        {(tester || (dev && current === 'share')) && (
          <div className="team-panel">
            <button
              disabled={busy}
              onClick={async () => {
                const path = await window.api.pickFile()
                if (path) void act('inspect', { path, kind })
              }}
            >
              选择{tester ? '验证证据' : 'HAP 安装包'}
            </button>
            {selection?.rev === p.rev && (
              <>
                <strong>
                  {selection.filename} · {selection.size} 字节
                </strong>
                <small>{selection.digest}</small>
                <span>
                  共享到 {p.title} · {p.members.map(person).join('、')}
                </span>
                <footer>
                  <button disabled={busy} onClick={() => act('discard')}>
                    保留本地
                  </button>
                  <button
                    className="ink-btn"
                    disabled={busy}
                    onClick={() => act('upload', { kind, confirm: true, digest: selection.digest })}
                  >
                    确认共享
                  </button>
                </footer>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
