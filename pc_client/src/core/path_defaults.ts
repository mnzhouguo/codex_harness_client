import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

export function resolveCodexPaths({
  cwd = process.cwd(),
  resourcesPath,
  releaseFirst = false,
  exists = existsSync,
}: {
  cwd?: string
  resourcesPath?: string
  releaseFirst?: boolean
  exists?: (path: string) => boolean
} = {}) {
  const root = resourcesPath ?? (basename(cwd) === 'pc_client' ? dirname(cwd) : cwd)
  const profiles = releaseFirst ? ['release', 'debug'] : ['debug', 'release']
  const candidates = resourcesPath
    ? [join(root, 'engine', 'codex.exe')]
    : [
        ...profiles.map(profile => join(root, '..', 'codex_harness', 'codex-rs', 'target', profile, 'codex.exe')),
        join(root, 'runtime', 'engine', 'codex.exe'),
      ]
  return {
    binary: candidates.find(path => exists(path)) ?? '',
    home: join(root, 'runtime', 'codex-home'),
  }
}
