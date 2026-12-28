import { useLocation } from 'react-router-dom'
import { WorkspacePage } from '../pages/WorkspacePage'
import { useAppStore } from '../stores/app_store'

export function ConversationRoute() {
  const id = useAppStore(s => s.activeId)
  const { state } = useLocation()
  return <WorkspacePage key={id} openDelivery={!!id && state?.deliveryId === id} />
}
