import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const destDir = join(root, 'dist', 'windows', 'staging', 'engine')
const candidates = [
  join(root, '..', 'codex_harness', 'codex-rs', 'target', 'release', 'codex.exe'),
  join(root, '..', 'codex_harness', 'codex-rs', 'target', 'debug', 'codex.exe'),
  'D:\\code\\codex_harness\\codex-rs\\target\\release\\codex.exe',
  'D:\\code\\codex_harness\\codex-rs\\target\\debug\\codex.exe',
]
const src = candidates.find((p) => existsSync(p))
if (!src) {
  console.error('未找到 codex_harness 自编译产物')
  process.exit(1)
}
mkdirSync(destDir, { recursive: true })
copyFileSync(src, join(destDir, 'codex.exe'))
console.log(`copied ${src}`)
