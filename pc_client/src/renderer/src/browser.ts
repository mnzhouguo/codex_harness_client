import { requestText } from './components/AppDialog'
import { createApi } from '@shared/api'
import type { IpcChannel } from '@shared/ipc'

async function invoke<T>(channel: IpcChannel, ...args: unknown[]): Promise<T> {
  const response = await fetch('/__workbench/' + channel, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args, (_, value) => value instanceof Uint8Array ? Array.from(value) : value),
  })
  const value = await response.json()
  if (!response.ok) throw new Error(value)
  return value
}

window.api = {
  browser: true,
  ...createApi(invoke, (cb) => {
    const stream = new EventSource('/__workbench/events')
    stream.onmessage = (event) => cb(JSON.parse(event.data))
    return () => stream.close()
  }),
  openDirectory: async () => requestText({title:'选择本机目录',placeholder:'请输入本机目录的完整路径',action:'选择'}),
  pickFile: async () => requestText({title:'选择本机文件',placeholder:'请输入本机文件的完整路径',action:'打开'}),
  revealFile: async (_id, path) => { await requestText({title:'复制文件路径',value:path,action:'完成'}) },
  clipboardFiles: async () => [],
}
