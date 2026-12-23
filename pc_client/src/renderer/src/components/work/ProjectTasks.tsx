import { useEffect, useState } from 'react'
import { Check, MessageSquarePlus } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { Project } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { Phase } from './Phase'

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
  const [issue, fail] = useState('')
  const { tasks = [], criteria = [] } = p
  const [params] = useSearchParams()
  const focusId = params.get('task')
  useEffect(() => {
    if (!focusId) return
    const el = document.getElementById('task-' + focusId)
    el?.focus({ preventScroll: true })
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [focusId])

  return (
    <div className="project-execution">
      {issue && <p role="alert">{issue}</p>}
      <section>
        <header>
          <h2>项目任务</h2>
          <small>共 {tasks.length} 项</small>
        </header>
        {tasks.map((t, i) => (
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
            {t.assignee === me && p.phase !== 'archived' && (
              <button onClick={() => startChat(t.id)}>
                <MessageSquarePlus size={15} /> 发起任务对话
              </button>
            )}
          </article>
        ))}
      </section>
      {criteria.length > 0 && (
        <section>
          <h2>验收标准</h2>
          {criteria.map((criterion, i) => (
            <article key={i}>
              <span className="step-no">{i + 1}</span>
              <div>{criterion}</div>
            </article>
          ))}
        </section>
      )}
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
    </div>
  )
}
