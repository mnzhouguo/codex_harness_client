import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveCodexPaths } from '../src/core/path_defaults.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const destDir = join(root, 'dist', 'windows', 'staging', 'engine')
const { binary: src } = resolveCodexPaths({ cwd: root, releaseFirst: true })
if (!src) {
  console.error('未找到 codex_harness 自编译产物')
  process.exit(1)
}
mkdirSync(destDir, { recursive: true })
copyFileSync(src, join(destDir, 'codex.exe'))
console.log(`copied ${src}`)
