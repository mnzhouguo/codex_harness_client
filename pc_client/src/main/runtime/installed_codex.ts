import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

function isFile(path: string) {
  try { return isAbsolute(path) && statSync(path, { throwIfNoEntry: false })?.isFile() }
  catch { return false } // 跳过无权访问的 PATH 目录
}

// npm 的 codex.cmd 是启动脚本。直接找原生程序，避免经 shell 启动。
export function findCodexOnPath(path: string) {
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  const vendor = join('vendor', arch + '-pc-windows-msvc', 'codex', 'codex.exe')
  for (const entry of path.split(delimiter)) {
    const dir = entry.trim().replace(/^"|"$/g, '')
    if (!isAbsolute(dir)) continue
    const npm = join(dir, 'node_modules', '@openai', 'codex')
    const binary = [
      join(dir, 'codex.exe'),
      join(npm, 'node_modules', '@openai', 'codex-win32-' + process.arch, vendor),
      join(npm, vendor),
    ].find(isFile)
    if (binary) return binary
  }
  return ''
}

let detected = ''

export async function installedCodex() {
  if (detected && isFile(detected)) return detected
  const cli = process.env.CODEX_APP_RUNTIME_CLI_PATH
  detected = cli && isFile(cli) ? cli : findCodexOnPath([process.env.PATH, join(homedir(), '.local', 'bin')].join(delimiter))
  if (!detected && process.platform === 'win32') {
    // 从开始菜单启动客户端时，Microsoft Store 版 Codex 通常不在 PATH 中。
    const shell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const result = await promisify(execFile)(shell, [
      '-NoProfile', '-NonInteractive', '-Command', '(Get-AppxPackage -Name OpenAI.Codex).InstallLocation',
    ], { windowsHide: true, timeout: 5000 }).catch(() => null)
    const path = join(result?.stdout.trim() ?? '', 'app', 'resources', 'codex.exe')
    if (isFile(path)) detected = path
  }
  if (!detected) throw Error('未找到本机 Codex，请安装 Codex 或将 codex.exe 加入 PATH 后重启客户端')
  return detected
}
