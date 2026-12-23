import { notify } from '../components/AppDialog'
import type { Conversation, RunTarget } from '@shared/models/conversation'
import type { TurnPrompt } from '@shared/models/turn_prompt'
import { create } from 'zustand'
import type { LlmProvider } from '@shared/models/llm_provider'
import type { BrainstormSession } from '@shared/models/brainstorm_session'

export type TimelineItem = {
  id: string
  kind: string
  text: string
  title?: string
  paths: string[]
  running: boolean
  phase?: string
  elapsedSeconds?: number
}


export type DeliveredFile = {
  path: string
  basename: string
  source: string
  line?: number
}

export type WorkSnapshot = {
  agents?: {id:string;role:string}[]
  catalog?: {skills: Record<string,{name:string;description:string}>;connectors:Record<string,{name:string}>}
  account?: { name: string; avatarUrl?: string; workspaceName?: string; canCreate: boolean; admin: boolean }
  people?: {
    id: string
    name: string
    fullName?: string | null
    position?: string | null
    external?: boolean
    disabled?: boolean
  }[]
  me?: string
  projects?: Array<Record<string, unknown>>
  error?: string | null
}

export type AppSnapshot = {
  conversations: Conversation[]
  activeId: string | null
  workDirectory: string
  groups: Array<{ name: string; path: string }>
  llmProviders: LlmProvider[]
  activeProviderId: string
  selectedModel: string
  modelCatalog: string[]
  openDocumentPath: string | null
  openDocumentText: string
  deliveryError: string | null
  composerDraft: string
  turnRunning: boolean
  runTarget: RunTarget | null
  runStates?: Record<string, string>
  runningId: string | null
  pendingPrompt: (TurnPrompt & { requestId: string }) | null
  deliveredFiles: DeliveredFile[]
  cloudBaseUrl: string
  cloudWorkspaceId: number
  brainstorms: BrainstormSession[]
  doubaoAsrApiKey: string
  work: WorkSnapshot
  codexBinaryPath: string
  codexHomePath: string
  narLibraryPath: string
  autoStartRuntime: boolean
  runtimeStatus: 'idle' | 'ready' | 'failed'
  documentWidth: number | null
  chipExpertEmployeeId: string
  deviceCliPath: string
  ohRootPath: string
}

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
  narLibraryPath: '',
  autoStartRuntime: true,
  runtimeStatus: 'idle',
  documentWidth: null,
  chipExpertEmployeeId: '',
  deviceCliPath: '',
  ohRootPath: '',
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
    const snapshot = await window.api.openFile(id, path, line) as AppSnapshot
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
