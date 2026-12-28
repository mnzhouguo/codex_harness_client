import type { LibraryMarks } from './models/library'
import type { Conversation, RunTarget } from './models/conversation'
import type { TurnPrompt } from './models/turn_prompt'
import type { LlmProvider } from './models/llm_provider'
import type { BrainstormSession } from './models/brainstorm_session'

import type { Asset } from './models/project_asset'
import type { WorkSnapshot } from './models/project'
import type { LocalWorkspace } from './models/local_workspace'

export type DeliveredFile = {
  path: string
  basename: string
  source: 'fileChange' | 'citation' | 'documentEdit' | 'userOpen'
  purpose?: string
  line?: number
}

export type AppSnapshot = {
  ontologyAvailable?: boolean
  ontologyJob?:{id:string;message:string}
  conversations: Conversation[]
  activeId: string | null
  workDirectory: string
  groups: Array<{ name: string; path: string }>
  llmProviders: LlmProvider[]
  defaultProviderId?: string
  webSearch?: boolean
  searchAllowed?: boolean
  encryptedStorage?: boolean
  ontology?: { bridgeUrl: string; keyFile: string; jobs: boolean; connectorId: string }
  activeProviderId: string
  selectedModel: string
  modelCatalog: string[]
  openDocumentPath: string | null
  openDocumentText: string
  deliveryError: string | null
  composerDraft: string
  turnRunning: boolean
  runTarget: RunTarget | null
  runStates: Record<string, string>
  runningId: string | null
  pendingPrompt: (TurnPrompt & { requestId: string }) | null
  deliveredFiles: DeliveredFile[]
  cloudBaseUrl: string
  cloudWorkspaceId: number
  brainstorms: BrainstormSession[]
  doubaoAsrApiKey: string
  work: WorkSnapshot
  localWorkspace?: LocalWorkspace
  personal?: LibraryMarks & { assets: Asset[]; assetStatus: string }
  codexBinaryPath: string
  codexHomePath: string
  autoStartRuntime: boolean
  runtimeStatus: 'idle' | 'ready' | 'failed'
  documentWidth: number | null
}
