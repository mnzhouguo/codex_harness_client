import { notify } from '../components/AppDialog'
import { create } from 'zustand'
import type { Conversation } from '@shared/models/conversation'
import type { AppSnapshot } from '@shared/app_snapshot'

type Draft = { skillRefs?: string[]; quotes?: string[]; answers?:Record<string,string>; text: string; files: string[]; error: string }
export const blankDraft: Draft = { skillRefs: [], quotes: [], text: '', files: [], error: '' }

export function hasDraft(draft?: Draft) {
  return !!(draft?.text.trim() || draft?.files.length || draft?.quotes?.length || draft?.skillRefs?.length)
}

// 队列只保存发送文本，退回编辑时将每条消息开头的技能还原为标签。
export function restoreQueuedDraft(draft: Draft | undefined, queued: string, prepend = false) {
  const refs = new Set(draft?.skillRefs)
  const body = queued.replace(/^(?:\/(?:本地技能|技能)「[^」\n]+」 ?)+/gm, prefix => {
    for (const ref of prefix.matchAll(/\/(?:本地技能|技能)「[^」\n]+」/g)) refs.add(ref[0])
    return ''
  })
  const parts = prepend ? [body, draft?.text] : [draft?.text, body]
  return { text: parts.filter(Boolean).join('\n'), skillRefs: [...refs] }
}

type SettingsTab = 'directories' | 'cloud' | 'models' | 'voice' | 'runtime'

type Store = AppSnapshot & {
  drafts: Record<string, Draft>
  reading?: { path: string; anchor?: string; snippet?: string }
  editDraft: (id: string, patch: Partial<Draft>) => void
  settingsOpen: boolean
  settingsTab: SettingsTab
  deliveryTab: string
  setDeliveryTab: (tab:string)=>void
  deliveryVisible: boolean
  hydrate: (snap: AppSnapshot) => void
  setSettingsOpen: (open: boolean, tab?: SettingsTab) => void
  setDeliveryVisible: (open: boolean) => void
}

const empty: AppSnapshot = {
  conversations: [],
  activeId: null,
  workDirectory: '',
  groups: [],
  llmProviders: [],
  activeProviderId: '',
  selectedModel: '',
  installedThreadModel: '',
  modelCatalog: [],
  openDocumentPath: null,
  openDocumentText: '',
  deliveryError: null,
  composerDraft: '',
  turnRunning: false,
  runTarget: null,
  runStates: {},
  queuedMessages: [],
  runningId: null,
  pendingPrompt: null,
  deliveredFiles: [],
  cloudBaseUrl: '',
  cloudWorkspaceId: 0,
  brainstorms: [],
  doubaoAsrApiKey: '',
  work: { projects: [], error: '连接任务平台…' },
  codexBinaryPath: '',
  codexKernel: 'custom',
  codexHomePath: '',
  autoStartRuntime: false,
  queueFollowUps: false,
  runtimeStatus: 'idle',
  documentWidth: null,
}

export const useAppStore = create<Store>((set) => ({
  ...empty,
  drafts: {},
  editDraft: (id, patch) => set(s => ({
    drafts: { ...s.drafts, [id]: { ...(s.drafts[id] ?? blankDraft), ...patch } },
  })),
  settingsOpen: false,
  settingsTab: 'directories',
  deliveryTab:'交付成果',
  setDeliveryTab: deliveryTab=>set({deliveryTab}),
  deliveryVisible: false,
  hydrate: (snap) => set((prev) => ({
    ...snap,
    localWorkspace: snap.localWorkspace,
    ...(snap.activeId !== prev.activeId ? { reading: undefined } : {}),
  })),
  setSettingsOpen: (open, tab = 'directories') => set({ settingsOpen: open, settingsTab: tab }),
  setDeliveryVisible: (open) => set({ deliveryVisible: open }),
}))

export function activeConversation(state: AppSnapshot): Conversation | undefined {
  return state.conversations.find((c) => c.id === state.activeId)
}

export function hasUserMessage(chat: Conversation): boolean {
  return chat.messages.some((message) => message.kind === 'userText')
}

export async function openNewConversation(projectId?: string, taskId?: string) {
  const { conversations, drafts, runStates, hydrate } = useAppStore.getState()
  // 未发送的草稿没有历史入口，回到同一项目或任务时继续编辑。
  const pending = conversations.find(({ id, messages, environment: { project } }) => {
    return !messages.length && !runStates[id] && project?.projectId === projectId && project?.taskId === taskId &&
      hasDraft(drafts[id])
  })
  hydrate(pending
    ? await window.api.selectConversation(pending.id)
    : await window.api.createConversation(projectId, taskId))
}

export function openSnippet(path: string, snippet: string) {
  useAppStore.setState({ deliveryVisible: true, deliveryTab: '交付成果', reading: { path, snippet } })
}

export async function openDeliveryFile(id: string | null, path: string, line?: number, reveal = false, anchor?: string) {
  if (!id || useAppStore.getState().activeId !== id) return
  try {
    const snapshot = await window.api.openFile(id, path, line)
    if (useAppStore.getState().activeId !== id) return
    useAppStore.setState({ ...snapshot, reading: { path, anchor: anchor || (line ? 'L' + line : undefined) } })
    if (reveal) {
      useAppStore.getState().setDeliveryTab('交付成果')
      useAppStore.getState().setDeliveryVisible(true)
      if (snapshot.openDocumentPath) {
        window.dispatchEvent(new CustomEvent('file-area-open', { detail: snapshot.openDocumentPath }))
      }
    }
  } catch (error) {
    if (useAppStore.getState().activeId === id) notify(String(error))
  }
}
