import { notify } from '../components/AppDialog'
import { create } from 'zustand'
import type { Conversation } from '@shared/models/conversation'
import type { AppSnapshot } from '@shared/app_snapshot'

type Draft = { answers?:Record<string,string>; text: string; files: string[]; error: string }
export const blankDraft: Draft = { text: '', files: [], error: '' }

type Store = AppSnapshot & {
  drafts: Record<string, Draft>
  editDraft: (id: string, patch: Partial<Draft>) => void
  settingsOpen: boolean
  settingsTab: 'knowledge' | 'models' | 'voice'
  deliveryTab: string
  setDeliveryTab: (tab:string)=>void
  libraryMode: boolean
  setLibraryMode: (open: boolean) => void
  deliveryVisible: boolean
  hydrate: (snap: AppSnapshot) => void
  setSettingsOpen: (open: boolean, tab?: 'knowledge' | 'models' | 'voice') => void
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
  cloudBaseUrl: 'http://127.0.0.1:3780',
  cloudWorkspaceId: 1,
  brainstorms: [],
  doubaoAsrApiKey: '',
  work: { projects: [], error: '连接任务平台…' },
  codexBinaryPath: '',
  codexHomePath: '',
  autoStartRuntime: true,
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
  settingsTab: 'models',
  deliveryTab:'交付成果',
  setDeliveryTab: deliveryTab=>set({deliveryTab}),
  libraryMode: false,
  setLibraryMode: (open) => set({ libraryMode: open }),
  deliveryVisible: false,
  hydrate: (snap) => set({ ...snap }),
  setSettingsOpen: (open, tab) => set({ settingsOpen: open, ...(tab ? { settingsTab: tab } : {}) }),
  setDeliveryVisible: (open) => set({ deliveryVisible: open }),
}))

export function activeConversation(state: AppSnapshot): Conversation | undefined {
  return state.conversations.find((c) => c.id === state.activeId)
}

export async function openDeliveryFile(id: string | null, path: string, line?: number, reveal = false) {
  if (!id || useAppStore.getState().activeId !== id) return
  try {
    const snapshot = await window.api.openFile(id, path, line)
    if (useAppStore.getState().activeId !== id) return
    useAppStore.getState().hydrate(snapshot)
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
