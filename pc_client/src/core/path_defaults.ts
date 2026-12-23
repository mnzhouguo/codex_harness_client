import { existsSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'

export function defaultCodexBinaryPath(): string {
  return 'D:\\code\\codex_harness\\codex-rs\\target\\debug\\codex.exe'
}

export function detectDefaultCodexBinaryPath(opts: {
  installRoot?: string
  cwd?: string
  exists?: (path: string) => boolean
} = {}): string | null {
  const exists = opts.exists ?? existsSync
  const cwd = opts.cwd ?? process.cwd()
  const installRoot = opts.installRoot ?? dirname(process.execPath)
  const candidates = [
    join(installRoot, 'engine', 'codex.exe'),
    join(cwd, 'engine', 'codex.exe'),
    defaultCodexBinaryPath(),
    'D:\\code\\codex_harness\\codex-rs\\target\\release\\codex.exe',
    normalize(join(cwd, '..', 'codex_harness', 'codex-rs', 'target', 'debug', 'codex.exe')),
    normalize(join(cwd, '..', 'codex_harness', 'codex-rs', 'target', 'release', 'codex.exe')),
  ]
  return candidates.find((path) => exists(path)) ?? null
}

export function resolveDefaultCodexHomePath(opts: {
  installRoot?: string
  cwd?: string
  existsDir?: (path: string) => boolean
} = {}): string {
  const existsDir = opts.existsDir ?? existsSync
  const cwd = opts.cwd ?? process.cwd()
  const installRoot = opts.installRoot ?? dirname(process.execPath)
  const candidates = [
    join(installRoot, 'runtime', 'codex-home'),
    normalize(join(cwd, 'runtime', 'codex-home')),
    normalize(join(cwd, '..', 'runtime', 'codex-home')),
    'D:\\code\\codex_harness_client\\runtime\\codex-home',
  ]
  return candidates.find((path) => existsDir(path)) ?? candidates[candidates.length - 1]
}
