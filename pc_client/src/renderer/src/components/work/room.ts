import { create } from 'zustand'
import { useEffect, useEffectEvent, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'

export type Inbox = {
  project: string
  firstId: number
  seen: number
  unread: number
  latest: number
  mention: number
  muted: number
}
export type RoomRef = {
  kind: 'member' | 'all' | 'plan' | 'task' | 'file'
  id: string
  start: number
  end: number
}
export type Message = {
  refs?: RoomRef[] | null
  id: number
  sender: string
  nonce: string
  body: string
  created: number
  recalled: number
  filename?: string
  bytes?: number
  reply?: number
  revision: number
}
export type History = {
  from?: number
  items: Message[]
  cursor: number
  more: boolean
  seen: number
  firstId?: number
  muted: boolean
}
export type Outgoing = {
  refs?: RoomRef[]
  nonce: string
  body: string
  mentions: string[]
  reply?: number
  file?: { name: string; data: string }
  error?: string
}

export const useInbox = create<{ rooms: Inbox[]; tick: number; pending: Record<string, Outgoing[]> }>(() => ({
  rooms: [],
  tick: 0,
  pending: {},
}))
export const recent = new Map<string, History>()
export const refreshRoom = () => useInbox.setState((s) => ({ tick: s.tick + 1 }))
export function mergeMessages(current: Message[], incoming: Message[]) {
  const map = new Map(current.map((m) => [m.id, m]))
  for (const m of incoming) if ((map.get(m.id)?.revision ?? 0) <= m.revision) map.set(m.id, m)
  return [...map.values()].sort((a, b) => a.id - b.id)
}
export function useScope() {
  return useAppStore((s) => JSON.stringify([s.cloudBaseUrl, s.cloudWorkspaceId, s.work.me]))
}
export function request<T>(scope: string, project: string, op: string, data: object = {}) {
  return window.api.workRequest({ ...data, scope, project, op: 'room_' + op }) as Promise<T>
}
export function draftKey(scope: string, project: string) {
  return 'project-room:' + scope + ':' + project
}

// 每个视图只保留一个进行中的读取。读取期间再次收到通知，只需在结束后再读一次。
export function useRoomUpdates(view: unknown, load: (active: () => boolean) => Promise<void>) {
  const signal = useAppStore((s) => s.work.roomSignal)
  const protocol = useAppStore((s) => s.work.roomProtocol)
  const tick = useInbox((s) => s.tick)
  const read = useEffectEvent(load)
  const trigger = useRef<() => void>(() => {})
  useEffect(() => {
    if (!protocol) return
    let active = true
    let running = false
    let pending = false
    trigger.current = async () => {
      pending = true
      if (running) return
      running = true
      try {
        while (active && pending) {
          pending = false
          await read(() => active)
        }
      } finally {
        running = false
      }
    }
    return () => {
      active = false
      trigger.current = () => {}
    }
  }, [view, protocol])
  useEffect(() => {
    trigger.current()
  }, [view, protocol, signal, tick])
}

export function RoomSync() {
  const scope = useScope()
  const navigate = useNavigate()
  const protocol = useAppStore((s) => s.work.roomProtocol)
  const projects = useAppStore((s) => s.work.projects)
  const initialized = useRef(false)
  useEffect(
    () => () => {
      recent.clear()
      initialized.current = false
      useInbox.setState({ rooms: [], pending: {} })
    },
    [scope],
  )
  useEffect(() => {
    if (!protocol || !projects || useAppStore.getState().work.error) return
    const keys = new Set(projects.map((p) => draftKey(scope, p.id)))
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(draftKey(scope, '')) && !keys.has(key)) {
        localStorage.removeItem(key)
        recent.delete(key)
      }
    }
    for (const key of recent.keys()) if (!keys.has(key)) recent.delete(key)
    const pending = useInbox.getState().pending
    if (Object.keys(pending).some((k) => !keys.has(k)))
      useInbox.setState({ pending: Object.fromEntries(Object.entries(pending).filter(([key]) => keys.has(key))) })
  }, [projects, scope, protocol])
  useEffect(() => {
    if (!protocol) return
    const timer = setInterval(refreshRoom, 30000)
    window.addEventListener('online', refreshRoom)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', refreshRoom)
    }
  }, [protocol])
  useRoomUpdates(scope, async (active) => {
    await request<{ rooms: Inbox[] }>(scope, '', 'inbox')
      .then(({ rooms }) => {
        if (!active()) return
        const previous = useInbox.getState().rooms
        useInbox.setState({ rooms })
        if (initialized.current && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          for (const r of rooms) {
            const old = previous.find((p) => p.project === r.project)
            const id = r.muted ? r.mention : r.latest
            if (!id || id <= Math.max(old?.latest || 0, old?.seen || 0)) continue
            if (document.hasFocus() && document.querySelector('[data-room="' + r.project + '"]')) continue
            const project = useAppStore.getState().work.projects?.find((p) => p.id === r.project)
            if (!project) continue
            const n = new Notification(project.title, {
              tag: r.project,
              body: r.mention ? '有人 @我' : '收到新的项目消息',
            })
            n.onclick = () => {
              window.focus()
              navigate('/projects/' + r.project + '?room=' + id)
              n.close()
            }
          }
        }
        initialized.current = true
      })
      .catch(() => {})
  })
  return null
}
