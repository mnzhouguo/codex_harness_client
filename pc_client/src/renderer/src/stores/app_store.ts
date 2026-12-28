import { notify } from '../components/AppDialog'
import { create } from 'zustand'
import type { Conversation } from '@shared/models/conversation'
import type { AppSnapshot } from '@shared/app_snapshot'

type Draft = { quotes?: string[]; answers?:Record<string,string>; text: string; files: string[]; error: string }
export const blankDraft: Draft = { quotes: [], text: '', files: [], error: '' }

type SettingsTab = 'directories' | 'cloud' | 'models' | 'voice'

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
  modelCatalog: [],
  openDocumentPath: null,
  openDocumentText: '',
  deliveryError: null,
  composerDraft: '',
  turnRunning: false,
  runTarget: null,
  runStates: {},
  runningId: null,
  pendingPrompt: null,
  deliveredFiles: [],
  cloudBaseUrl: '',
  cloudWorkspaceId: 0,
  brainstorms: [],
  doubaoAsrApiKey: '',
  work: { projects: [], error: '连接任务平台…' },
  codexBinaryPath: '',
  codexHomePath: '',
  autoStartRuntime: false,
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
