import type { Conversation } from './conversation'
import type { WorkSnapshot } from './project'

export function chatConnectors(work: WorkSnapshot, chat: Conversation, startProject?: string) {
  const { project: ref, expertEmployeeId } = chat.environment
  if (startProject && (ref || chat.messages.length)) return []
  const project = work.projects?.find(p => p.id === (startProject ?? ref?.projectId))
  if (!project || project.phase === 'archived' || !work.me || work.me !== chat.ownerId ||
      !project.members?.includes(work.me) || work.error) return []
  const task = project.tasks?.find(t => t.id === ref?.taskId)
  if (ref?.taskId && (!task || task.assignee !== work.me || task.status === 'cancelled')) return []
  const expert = work.agents?.find(e => e.id === expertEmployeeId && ref?.expertIds.includes(e.id))
  return (project.connectors ?? []).flatMap(id => {
    const item = work.catalog?.connectors?.[id]
    if (!item || item.kind !== 'mcp' || (task?.connectors && !task.connectors.includes(id))) return []
    const linked = !!expert?.connectorIds?.includes(id)
    const ready = !!item.ready && !!item.revision
    const selected = chat.connectorChoices?.[id]
    return [{ ...item, id, revision: item.revision ?? 0, ready, linked, selected,
      enabled: ready && (selected ?? (linked || !!item.autoEnable)) }]
  })
}

export type ChatConnector = ReturnType<typeof chatConnectors>[number]
