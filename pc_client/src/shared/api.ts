import type { TaskOutput } from './models/library'
import type { AppSnapshot } from './app_snapshot'
import type { QueueChange } from './models/message'
import type { WorkSnapshot } from './models/project'
import type { LocalAction, WorkspaceDetails } from './models/local_workspace'
import type { CodexKernel, RunTarget } from './models/conversation'
import type { MeetingInput } from './models/brainstorm_session'
import { IpcChannels, type IpcChannel } from './ipc'

type Invoke = <T = unknown>(channel: IpcChannel, ...args: unknown[]) => Promise<T>
type Subscribe = (cb: (state: AppSnapshot) => void) => () => void

export function createApi(invoke: Invoke, onState: Subscribe) {
  return {
    approveOntology:(id:string,confirmed:boolean)=>invoke<void>(IpcChannels.ontologyApprove,id,confirmed),
    getState: () => invoke<AppSnapshot>(IpcChannels.stateGet),
    localWorkspace: (id: string, action?: LocalAction) =>
      invoke<WorkspaceDetails>(IpcChannels.localWorkspace, id, action),
    onState,
    createConversation: (projectId?: string, taskId?: string) => invoke<AppSnapshot>(IpcChannels.conversationCreate, projectId, taskId),
    manageConversation: (id: string, action: 'rename' | 'pin' | 'unpin' | 'delete', title?: string) =>
      invoke<AppSnapshot>(IpcChannels.conversationManage, id, action, title),
    selectConversation: (id: string) => invoke<AppSnapshot>(IpcChannels.conversationSelect, id),
    send: (id: string, text: string, files: string[]) => invoke<void>(IpcChannels.conversationSend, id, text, files),
    stop: (target: RunTarget) => invoke<void>(IpcChannels.conversationStop, target),
    answerPrompt: (target: RunTarget, requestId: string, result: unknown) =>
      invoke<void>(IpcChannels.promptAnswer, target, requestId, result),
    libraryOutputs: () => invoke<TaskOutput[]>(IpcChannels.libraryOutputs),
    listFiles: (id:string,path:string) => invoke<{name:string;directory:boolean}[]>(IpcChannels.fileList,id,path),
    openFile: (id: string | null, path: string, line?: number) => invoke<AppSnapshot>(IpcChannels.fileOpen, id, path, line),
    readFile: (id: string | null, path: string, encoding?: 'utf8' | 'base64') => invoke<string>(IpcChannels.fileRead, id, path, encoding),
    saveFile: (id: string | null, path: string, contents: string) => invoke<boolean>(IpcChannels.fileSave, id, path, contents),
    revealFile: (id: string | null, path: string) => invoke<void>(IpcChannels.fileReveal, id, path),
    openWebLink: (href: string) => invoke<void>(IpcChannels.webOpen, href),
    openDirectory: () => invoke<string | null>(IpcChannels.dialogOpenDirectory),
    pickFile: () => invoke<string | null>(IpcChannels.dialogOpenFile),
    probeModels: (provider: unknown) => invoke<string[]>(IpcChannels.modelProbe, provider),
    getSettings: () => invoke<AppSnapshot>(IpcChannels.settingsGet),
    saveSettings: (patch: unknown) => invoke<AppSnapshot>(IpcChannels.settingsSave, patch),
    minimize: () => invoke<void>(IpcChannels.windowMinimize),
    maximize: () => invoke<void>(IpcChannels.windowMaximize),
    close: () => invoke<void>(IpcChannels.windowClose),
    clipboardFiles: () => invoke<string[]>(IpcChannels.clipboardFiles),
    asrStart: (id: string, token: string) => invoke<void>(IpcChannels.asrStart, id, token),
    asrPcm: (pcm: Uint8Array, token: string) => invoke<void>(IpcChannels.asrPcm, pcm, token),
    asrStop: (token: string) => invoke<void>(IpcChannels.asrStop, token),
    steer: (target: RunTarget, text: string) => invoke<void>(IpcChannels.conversationSteer, target, text),
    changeQueue: (target: RunTarget, change: QueueChange) => invoke<void>(IpcChannels.conversationQueue, target, change),
    workList: () => invoke<WorkSnapshot>(IpcChannels.workList),
    workRequest: (body: unknown) => invoke(IpcChannels.workRequest, body),
    openMeeting: (scope: string, project: string, invite: string | number) =>
      invoke<string | null>(IpcChannels.meetingOpen, scope, project, invite),
    brainstormSave: (data: MeetingInput) => invoke<string>(IpcChannels.brainstormSave, data),
    brainstormSummarize: (id: string) => invoke<void>(IpcChannels.brainstormSummarize, id),
    brainstormPick: (id: string, index: number, selected: boolean) =>
      invoke<void>(IpcChannels.brainstormPick, id, index, selected),
    selectModel: (id: string, model: string, installed = false) => invoke<AppSnapshot>(IpcChannels.modelSelect, id, model, installed),
    detectCodexBinary: (kernel?: CodexKernel) => invoke<string>(IpcChannels.runtimeDetect, kernel),
    getCodexDefaultModel: (id: string) => invoke<string>(IpcChannels.runtimeDefaultModel, id),
    getCodexModels: (id: string) => invoke<string[]>(IpcChannels.runtimeModels, id),
    stopRuntime: () => invoke<AppSnapshot>(IpcChannels.runtimeStop),
  }
}
