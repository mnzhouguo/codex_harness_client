import type { RunTarget } from './models/conversation'
import { IpcChannels, type IpcChannel } from './ipc'

type Invoke = <T = unknown>(channel: IpcChannel, ...args: unknown[]) => Promise<T>
type Subscribe = (cb: (state: unknown) => void) => () => void

export function createApi(invoke: Invoke, onState: Subscribe) {
  return {
    getState: () => invoke(IpcChannels.stateGet),
    onState,
    createConversation: (projectId?: string, taskId?: string) => invoke(IpcChannels.conversationCreate, projectId, taskId),
    selectConversation: (id: string) => invoke(IpcChannels.conversationSelect, id),
    send: (id: string, text: string, files: string[]) => invoke<void>(IpcChannels.conversationSend, id, text, files),
    stop: (target: RunTarget) => invoke<void>(IpcChannels.conversationStop, target),
    answerPrompt: (target: RunTarget, requestId: string, result: unknown) =>
      invoke<void>(IpcChannels.promptAnswer, target, requestId, result),
    listFiles: (id:string,path:string) => invoke<{name:string;directory:boolean}[]>(IpcChannels.fileList,id,path),
    openFile: (id: string | null, path: string, line?: number) => invoke(IpcChannels.fileOpen, id, path, line),
    readFile: (id: string | null, path: string, encoding?: 'utf8' | 'base64') => invoke<string>(IpcChannels.fileRead, id, path, encoding),
    saveFile: (id: string | null, path: string, contents: string) => invoke<boolean>(IpcChannels.fileSave, id, path, contents),
    revealFile: (id: string | null, path: string) => invoke<void>(IpcChannels.fileReveal, id, path),
    openDirectory: () => invoke<string | null>(IpcChannels.dialogOpenDirectory),
    pickFile: () => invoke<string | null>(IpcChannels.dialogOpenFile),
    getSettings: () => invoke(IpcChannels.settingsGet),
    saveSettings: (patch: unknown) => invoke(IpcChannels.settingsSave, patch),
    minimize: () => invoke<void>(IpcChannels.windowMinimize),
    maximize: () => invoke<void>(IpcChannels.windowMaximize),
    close: () => invoke<void>(IpcChannels.windowClose),
    clipboardFiles: () => invoke<string[]>(IpcChannels.clipboardFiles),
    asrStart: () => invoke<void>(IpcChannels.asrStart),
    asrPcm: (pcm: Uint8Array) => invoke<void>(IpcChannels.asrPcm, pcm),
    asrStop: () => invoke<void>(IpcChannels.asrStop),
    steer: (target: RunTarget, text: string) => invoke<void>(IpcChannels.conversationSteer, target, text),
    workList: () => invoke(IpcChannels.workList),
    workRequest: (body: unknown) => invoke(IpcChannels.workRequest, body),
    brainstormSelect: (id: string | null) => invoke(IpcChannels.brainstormSelect, id),
    selectModel: (id: string, model: string) => invoke(IpcChannels.modelSelect, id, model),
    stopRuntime: () => invoke(IpcChannels.runtimeStop),
  }
}
