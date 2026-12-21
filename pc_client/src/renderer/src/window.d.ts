export {}

declare global {
  interface Window {
    api: {
      getState: () => Promise<unknown>
      onState: (cb: (state: unknown) => void) => () => void
      createConversation: () => Promise<unknown>
      selectConversation: (id: string) => Promise<unknown>
      send: (text: string, files?: string[]) => Promise<unknown>
      stop: () => Promise<unknown>
      steer: (text: string, files?: string[]) => Promise<unknown>
      answerPrompt: (result: unknown) => Promise<unknown>
      openFile: (path: string, line?: number) => Promise<unknown>
      readFile: (path: string, encoding?: 'utf8' | 'base64') => Promise<string>
      saveFile: (path: string, contents: string) => Promise<boolean>
      revealFile: (path: string) => Promise<void>
      openDirectory: () => Promise<string | null>
      pickFile: () => Promise<string | null>
      getSettings: () => Promise<unknown>
      saveSettings: (patch: unknown) => Promise<unknown>
      minimize: () => Promise<void>
      maximize: () => Promise<void>
      close: () => Promise<void>
      clipboardFiles: () => Promise<string[]>
      asrStart: (apiKey: string) => Promise<void>
      asrPcm: (pcm: Uint8Array) => Promise<void>
      asrStop: () => Promise<void>
      workList: () => Promise<unknown>
      workRequest: (body: unknown) => Promise<unknown>
      brainstormSelect: (id: string | null) => Promise<unknown>
      selectModel: (model: string) => Promise<unknown>
      stopRuntime: () => Promise<unknown>
    }
  }
}
