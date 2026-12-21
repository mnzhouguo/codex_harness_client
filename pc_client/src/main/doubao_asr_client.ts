import WebSocket from 'ws'

export class DoubaoAsrClient {
  private socket: WebSocket | null = null

  start(apiKey: string): void {
    if (!apiKey.trim()) throw new Error('未配置豆包 ASR Key')
    this.socket = new WebSocket('wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async', {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
  }

  sendPcm(pcm: Buffer): void {
    this.socket?.send(pcm)
  }

  stop(): void {
    this.socket?.close()
    this.socket = null
  }
}
