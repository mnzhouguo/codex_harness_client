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

export type Conversation = {
  id: string
  title: string
  updatedAt?: string
  messages: TimelineItem[]
  expertRole?: string
}

export type DeliveredFile = {
  path: string
  basename: string
  source: string
  line?: number
}

export type WorkSnapshot = {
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
  pendingPrompt: {
    kind: string
    title: string
    detail: string
    questions?: Array<{ id: string; header: string; question: string; options: string[] }>
    permissions?: Record<string, unknown>
  } | null
  deliveredFiles: DeliveredFile[]
  cloudBaseUrl: string
  cloudWorkspaceId: number
  brainstorms: BrainstormSession[]
  activeBrainstormId: string | null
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

type Store = AppSnapshot & {
  settingsOpen: boolean
  settingsTab: 'knowledge' | 'models'
  deliveryVisible: boolean
  libraryMode: boolean
  hydrate: (snap: AppSnapshot) => void
  setSettingsOpen: (open: boolean, tab?: 'knowledge' | 'models') => void
  setDeliveryVisible: (open: boolean) => void
  setLibraryMode: (open: boolean) => void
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
  pendingPrompt: null,
  deliveredFiles: [],
  cloudBaseUrl: 'http://127.0.0.1:3780',
  cloudWorkspaceId: 1,
  brainstorms: [],
  activeBrainstormId: null,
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
  settingsOpen: false,
  settingsTab: 'models',
  deliveryVisible: false,
  libraryMode: false,
  hydrate: (snap) => set({ ...snap }),
  setSettingsOpen: (open, tab) => set({ settingsOpen: open, ...(tab ? { settingsTab: tab } : {}) }),
  setDeliveryVisible: (open) => set({ deliveryVisible: open }),
  setLibraryMode: (open) => set({ libraryMode: open }),
}))

export function activeConversation(state: AppSnapshot): Conversation | undefined {
  return state.conversations.find((c) => c.id === state.activeId)
}
