import { splitDocx } from './docxParts'

let parts: ReturnType<typeof splitDocx>
self.onmessage = ({ data }: MessageEvent<Uint8Array | number>) => {
  try {
    if (typeof data !== 'number') {
      parts = splitDocx(data)
      self.postMessage(parts?.index ?? null)
      return
    }
    const bytes = parts!.read(data)
    self.postMessage({ part: data, bytes }, { transfer: [bytes.buffer] })
  } catch {
    // 不适合分组的文档交回原预览器。
    self.postMessage(null)
  }
}
