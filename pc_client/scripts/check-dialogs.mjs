import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../src/', import.meta.url))
const rules = [
  /\b(?:showMessageBox(?:Sync)?|showErrorBox)\s*\(/,
  /(?:\b(?:window|globalThis|self)\s*\.\s*|(?<![\w.]))(?:alert|confirm)\s*\(/,
  /\b(?:window|globalThis|self)\s*\.\s*prompt\s*\(/,
  /\bdisableDialogs\s*:\s*false/,
  /<dialog\b|\.showModal\s*\(|(?<!\[)role\s*=\s*["'](?:alert)?dialog["']|@radix-ui\/react-dialog/,
]
for (const file of readdirSync(root, { recursive: true })) {
  if (!/\.(?:[mc]?[jt]sx?|html)$/.test(file)) continue
  const path = join(root, file)
  const name = relative(root, path).split(sep).join('/')
  const source = readFileSync(path, 'utf8')
  const checks = name === 'renderer/src/components/AppDialog.tsx' ? rules.slice(0, -1) : [...rules]
  if (name.startsWith('renderer/')) checks.push(/(?<![\w.])prompt\s*\(/)
  for (const rule of checks) {
    const hit = rule.exec(source)
    if (!hit) continue
    const line = source.slice(0, hit.index).split('\n').length
    console.error(name + ':' + line + ' 禁止系统弹窗或自建弹窗，请使用 AppDialog、ask、notify 或 requestText')
    process.exitCode = 1
  }
}
