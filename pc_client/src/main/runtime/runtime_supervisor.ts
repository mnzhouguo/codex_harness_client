import { spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { JsonRpcClient } from '../../core/json_rpc_client'

function wireLog(direction: string, line: string): void {
  const path = process.env.CODEX_WIRE_LOG
  if (path) appendFileSync(path, `${direction} ${line}\n`)
}

export class RuntimeSupervisor {
  private process: ChildProcess | null = null
  rpc: JsonRpcClient | null = null
  stderrLines: string[] = []

  get isRunning(): boolean {
    return this.process != null
  }

  async start(opts: {
    codexBinary: string
    codexHome: string
    extraEnv?: Record<string, string>
  }): Promise<JsonRpcClient> {
    await this.stop()
    const binary = opts.codexBinary.trim()
    if (!binary) throw new Error('Codex 可执行文件路径为空')
    if (!existsSync(binary)) throw new Error(`Codex 可执行文件不存在: ${binary}`)
    const home = opts.codexHome.trim()
    if (!home) throw new Error('CODEX_HOME 为空')
    mkdirSync(home, { recursive: true })

    const env = {
      ...process.env,
      CODEX_HOME: home,
      CODEX_INTERNAL_APP_SERVER_REMOTE_CONTROL_DISABLED: '1',
      ...(opts.extraEnv ?? {}),
      ...(process.platform === 'win32' ? { CODEX_WINDOWS_REGISTERED_CORE: '0' } : {}),
    }

    const child = spawn(binary, ['app-server', '--stdio'], {
      env,
      cwd: home,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.process = child
    this.stderrLines = []
    child.stderr?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (!line) continue
        this.stderrLines.push(line)
        if (this.stderrLines.length > 200) this.stderrLines.shift()
      }
    })
    child.stdout?.on('data', (chunk: Buffer | string) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (line.trim()) wireLog('<<', line)
      }
    })
    const rpc = new JsonRpcClient((line) => {
      wireLog('>>', line)
      child.stdin?.write(`${line}\n`)
    }, child.stdout ?? undefined)
    this.rpc = rpc
    child.once('error', error => rpc.close(error))
    child.stdin?.on('error', error => rpc.close(error))
    child.once('exit', () => {
      if (this.process === child) this.process = null
      rpc.close()
    })
    return rpc
  }

  async stop(): Promise<void> {
    const child = this.process
    this.process = null
    this.rpc?.close()
    this.rpc = null
    if (!child || child.exitCode != null) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        resolve()
      }, 3000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      child.kill()
    })
  }
}
