import { WorkspacePage } from '../pages/WorkspacePage'
import { useAppStore } from '../stores/app_store'

export function ConversationRoute() {
  const id = useAppStore(s => s.activeId)
  return <WorkspacePage key={id} />
}
