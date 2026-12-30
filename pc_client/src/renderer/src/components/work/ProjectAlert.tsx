import { useEffect } from 'react'
import { create } from 'zustand'
import { useAppStore } from '../../stores/app_store'
import { useInbox, useScope } from './room'

type Assignments = Record<string, string[]>
type Alerts = { key: string; seen: Set<string>; unread: Assignments }
const empty: Alerts = { key: '', seen: new Set(), unread: {} }
const useAlerts = create<Alerts>(() => empty)
const taskKey = (project: string, task: string) => JSON.stringify([project, task])

function loadSeen(key: string) {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Array.isArray(ids)) return new Set<string>(ids)
  } catch { /* 本地缓存不可用时从当前任务开始记录 */ }
}

function save(state: Alerts) {
  const previous = useAlerts.getState()
  if (previous.key !== state.key || previous.seen.size !== state.seen.size ||
      [...state.seen].some(id => !previous.seen.has(id))) {
    try {
      localStorage.setItem(state.key, JSON.stringify([...state.seen]))
    } catch { /* 存储空间不足时仍保留本次登录的已读状态 */ }
  }
  useAlerts.setState(state)
}

export function TaskAlertSync() {
  const key = 'project-tasks:' + useScope()
  const { projects, me, error, roomProtocol, catalog } = useAppStore(s => s.work)
  useEffect(() => () => { useAlerts.setState(empty) }, [key])
  useEffect(() => {
    // 离线恢复的项目目录没有任务，等首次完整同步后再建立基线。
    if (!me || error || !projects || (!roomProtocol && !catalog && !projects.some(p => p.tasks))) return
    const previous = useAlerts.getState()
    const known = previous.key === key ? previous.seen : loadSeen(key)
    const seen = new Set<string>()
    const unread: Assignments = {}
    for (const project of projects) {
      if (project.phase === 'archived') continue
      for (const task of project.tasks ?? []) {
        if (task.assignee !== me || task.status === 'done' || task.status === 'cancelled') continue
        const id = taskKey(project.id, task.id)
        if (!known || known.has(id)) seen.add(id)
        else (unread[project.id] ??= []).push(task.id)
      }
    }
    save({ key, seen, unread })
  }, [key, me, projects, error, roomProtocol, catalog])
  return null
}

export function readTask(project: string, task: string) {
  const { key, seen, unread } = useAlerts.getState()
  if (!unread[project]?.includes(task)) return
  save({
    key,
    seen: new Set(seen).add(taskKey(project, task)),
    unread: { ...unread, [project]: unread[project].filter(id => id !== task) },
  })
}

export const useNewTasks = (project: string) => useAlerts(s => s.unread[project])

export function ProjectAlert({ project }: { project?: string }) {
  const messages = useInbox(s => project ? s.rooms.find(r => r.project === project)?.unread ?? 0
    : s.rooms.reduce((sum, r) => sum + r.unread, 0))
  const tasks = useAlerts(s => project ? s.unread[project]?.length ?? 0
    : Object.values(s.unread).reduce((sum, ids) => sum + ids.length, 0))
  const count = messages + tasks
  if (!count) return null
  const title = [messages && messages + ' 条未读消息', tasks && tasks + ' 个新任务'].filter(Boolean).join('，')
  return <span className="project-alert" title={title} aria-hidden="true">{count > 99 ? '99+' : count}</span>
}
