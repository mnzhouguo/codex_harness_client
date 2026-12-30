export type JsonRpcWriteLine = (line: string) => void

export class JsonRpcException extends Error {
  raw?: Record<string, unknown>
  constructor(message: string, raw?: Record<string, unknown>) {
    super(message)
    this.raw = raw
  }
}

export type JsonRpcInbound =
  | { type: 'notification'; method: string; params: Record<string, unknown> }
  | { type: 'request'; id: unknown; method: string; params: Record<string, unknown> }

type Pending = {
  method: string
  resolve: (value: Record<string, unknown>) => void
  reject: (err: Error) => void
}

/** 行分隔 JSON-RPC，无 jsonrpc: "2.0" 字段。 */
export class JsonRpcClient {
  private nextId = 1
  private closed = false
  private closeListeners = new Set<(error: Error) => void>()
  private buffer = ''
  private pending = new Map<unknown, Pending>()
  private listeners = new Set<(event: JsonRpcInbound) => void>()

  constructor(
    private readonly writeLine: JsonRpcWriteLine,
    stdout?: NodeJS.ReadableStream,
    private readonly traceInbound?: (line: string, requestMethod?: string) => void,
  ) {
    stdout?.setEncoding('utf8')
    stdout?.on('data', (chunk: string) => this.push(chunk))
    stdout?.on('end', () => this.close(new Error('JSON-RPC stdout closed')))
  }

  get isClosed() {
    return this.closed
  }

  onClose(listener: (error: Error) => void): void {
    this.closeListeners.add(listener)
  }

  onEvent(listener: (event: JsonRpcInbound) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  request(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.closed) return Promise.reject(new Error('JSON-RPC client is closed'))
    const id = this.nextId++
    const payload: Record<string, unknown> = { id, method }
    if (params) payload.params = params
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, resolve, reject })
      try {
        this.writeLine(JSON.stringify(payload))
      } catch (error) {
        this.pending.delete(id)
        reject(error)
      }
    })
  }

  notify(method: string, params?: Record<string, unknown>): void {
    if (this.closed) return
    const payload: Record<string, unknown> = { method }
    if (params) payload.params = params
    this.writeLine(JSON.stringify(payload))
  }

  respond(id: unknown, result: Record<string, unknown>): void {
    if (this.closed) return
    this.writeLine(JSON.stringify({ id, result }))
  }

  close(error = new Error('JSON-RPC client closed')): void {
    if (this.closed) return
    this.closed = true
    this.failAll(error)
    for (const listener of this.closeListeners) listener(error)
    this.closeListeners.clear()
    this.listeners.clear()
  }

  push(chunk: string): void {
    this.buffer += chunk
    const lines = this.buffer.split(/\r?\n/)
    this.buffer = lines.pop() ?? ''
    for (const line of lines) this.onLine(line)
  }

  private failAll(err: Error): void {
    for (const pending of this.pending.values()) pending.reject(err)
    this.pending.clear()
  }

  private onLine(line: string): void {
    const trimmed = line.trim()
    if (!trimmed) return
    let msg: Record<string, unknown>
    try {
      const decoded = JSON.parse(trimmed) as unknown
      if (!decoded || typeof decoded !== 'object') return
      msg = decoded as Record<string, unknown>
    } catch {
      return
    }

    const id = msg.id
    if (msg.method || this.pending.has(id)) this.traceInbound?.(trimmed, this.pending.get(id)?.method)
    const err = msg.error
    if (id != null && err != null) {
      const pending = this.pending.get(id)
      this.pending.delete(id)
      const message =
        typeof err === 'object' && err && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'JSON-RPC error'
      pending?.reject(new JsonRpcException(message, msg))
      return
    }
    if (id != null && 'result' in msg) {
      const pending = this.pending.get(id)
      this.pending.delete(id)
      const result = msg.result
      pending?.resolve(
        result && typeof result === 'object'
          ? (result as Record<string, unknown>)
          : { value: result },
      )
      return
    }

    const method = typeof msg.method === 'string' ? msg.method : ''
    if (!method) return
    const params =
      msg.params && typeof msg.params === 'object'
        ? (msg.params as Record<string, unknown>)
        : {}
    const event: JsonRpcInbound =
      id != null
        ? { type: 'request', id, method, params }
        : { type: 'notification', method, params }
    for (const listener of this.listeners) listener(event)
  }
}
