import { randomUUID } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import WebSocket from 'ws'
import { config } from '../../core/client_config'

function frame(type: number, body: Buffer) {
  const header = Buffer.from([0x11, type, type === 0x10 ? 0x10 : 0, 0, 0, 0, 0, 0])
  header.writeUInt32BE(body.length, 4)
  return Buffer.concat([header, body])
}

function decode(data: Buffer) {
  const type = data[1] >> 4
  const flags = data[1] & 15
  if (data.length < 8 || data[0] >> 4 !== 1 || (type !== 9 && type !== 15)) throw Error('语音响应无效')
  let pos = (data[0] & 15) * 4
  if (type === 15) throw Error('语音识别失败，错误码 ' + data.readUInt32BE(pos))
  if (flags & 1) pos += 4
  const size = data.readUInt32BE(pos)
  const payload = data.subarray(pos + 4, pos + 4 + size)
  if (payload.length !== size) throw Error('语音响应不完整')
  const body = data[2] & 1 ? gunzipSync(payload) : payload
  const json = body.length ? JSON.parse(body.toString()) : {}
  const code = json.code ?? json.status_code
  if (code && ![1000, 20000000].includes(code)) throw Error('语音识别失败，错误码 ' + code)
  return { text: json.result?.text, last: !!(flags & 2) }
}

export class DoubaoAsrClient {
  private socket?: WebSocket
  private failure?: Error
  private finish?: (error?: Error) => void

  start(apiKey: string, onText: (text: string) => void, onClose: () => void): Promise<void> {
    if (!apiKey.trim()) throw Error('请先在设置中配置语音识别')
    const socket = new WebSocket(config.transport.speechUrl, {
      handshakeTimeout: config.transport.speechTimeoutMs,
      headers: {
        'X-Api-Key': apiKey.trim(),
        'X-Api-Resource-Id': 'volc.seedasr.sauc.duration',
        'X-Api-Request-Id': randomUUID(),
        'X-Api-Connect-Id': randomUUID(),
        'X-Api-Sequence': '-1',
      },
    })
    this.socket = socket
    return new Promise((resolve, reject) => {
      const fail = (error: Error) => {
        reject(error)
        if (this.socket !== socket) return
        this.failure = error
        this.close()
      }
      // ws 取消握手也会异步发出 error，关闭后仍需保留监听器。
      socket.on('error', () => fail(Error('语音连接失败，请检查网络和语音识别配置')))
      socket.on('close', () => {
        fail(Error('语音连接已断开，请重新录音'))
        onClose()
      })
      socket.on('open', () => {
        if (this.socket !== socket) return
        socket.send(
          frame(
            0x10,
            Buffer.from(
              JSON.stringify({
                user: { uid: 'pc-client' },
                audio: { format: 'pcm', codec: 'raw', rate: 16000, bits: 16, channel: 1 },
                request: { model_name: 'bigmodel', result_type: 'full', enable_itn: true, enable_punc: true },
              }),
            ),
          ),
        )
        resolve()
      })
      socket.on('message', (data: Buffer) => {
        if (this.socket !== socket) return
        try {
          const { text, last } = decode(data)
          if (typeof text === 'string' && text.trim()) onText(text)
          if (last) this.close()
        } catch (error) {
          fail(error instanceof Error ? error : Error('转写失败'))
        }
      })
    })
  }

  sendPcm(pcm: Buffer) {
    if (this.socket?.readyState !== WebSocket.OPEN || this.finish) throw this.failure ?? Error('录音已结束')
    this.socket.send(frame(0x20, pcm))
  }

  private close() {
    const socket = this.socket
    this.socket = undefined
    this.finish?.(this.failure)
    this.finish = undefined
    socket?.close()
  }

  async stop() {
    const socket = this.socket
    if (this.finish) return
    if (socket?.readyState !== WebSocket.OPEN) {
      this.close()
      if (this.failure) throw this.failure
      return
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.failure = Error('等待语音尾句超时，已保留收到的原文')
        this.close()
      }, 5000)
      this.finish = (error) => {
        clearTimeout(timer)
        if (error) reject(error)
        else resolve()
      }
      socket.send(frame(0x22, Buffer.alloc(0)))
    })
  }
}
