import processorUrl from './pcm-worklet.js?url&no-inline'

export class MeetingCapture {
  private token = crypto.randomUUID()
  private context?: AudioContext
  private stream?: MediaStream
  private node?: AudioWorkletNode
  private stopped = false
  private connecting = false
  private sent = Promise.resolve()

  async start(id: string, onError: (error: unknown) => void) {
    const context = new AudioContext({ sampleRate: 16000 })
    this.context = context
    await context.audioWorklet.addModule(processorUrl)
    if (this.stopped) return
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })
    if (this.stopped) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    this.stream = stream
    stream.getAudioTracks()[0].onended = () => onError(Error('麦克风已断开'))
    this.connecting = true
    await window.api.asrStart(id, this.token)
    if (this.stopped) {
      await window.api.asrStop(this.token)
      return
    }
    await context.resume()
    if (this.stopped) return
    const node = new AudioWorkletNode(context, 'meeting-pcm', { channelCount: 1 })
    this.node = node
    node.onprocessorerror = () => onError(Error('音频采集失败，请重新录音'))
    node.port.onmessage = ({ data }) => {
      if (data)
        this.sent = this.sent
          .then(() => window.api.asrPcm(new Uint8Array(data.buffer), this.token))
          .catch(onError)
    }
    context.createMediaStreamSource(stream).connect(node).connect(context.destination)
  }

  async stop() {
    if (this.stopped) return
    this.stopped = true
    this.stream?.getTracks().forEach((t) => t.stop())
    const node = this.node
    if (node) {
      await new Promise<void>((resolve) => {
        node.port.addEventListener('message', ({ data }) => {
          if (!data) resolve()
        })
        node.port.postMessage('flush')
        setTimeout(resolve, 250)
      })
      node.port.close()
      node.disconnect()
    }
    await this.context?.close()
    await this.sent
    if (this.connecting) await window.api.asrStop(this.token)
  }
}
