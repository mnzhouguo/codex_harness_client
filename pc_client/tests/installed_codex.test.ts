import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { findCodexOnPath } from '../src/main/runtime/installed_codex'

it('detects native Codex and npm installations without running scripts or searching the working directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex path-'))
  try {
    writeFileSync(join(root, 'codex.cmd'), '')
    const path = ['.', '', 'relative', '"' + root + '"'].join(delimiter)
    expect(findCodexOnPath(path)).toBe('')
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
    const npm = join(root, 'node_modules/@openai/codex/node_modules/@openai/codex-win32-' + process.arch,
      'vendor', arch + '-pc-windows-msvc', 'codex', 'codex.exe')
    mkdirSync(dirname(npm), { recursive: true })
    writeFileSync(npm, '')
    expect(findCodexOnPath(path)).toBe(npm)
    const exe = join(root, 'codex.exe')
    writeFileSync(exe, '')
    expect(findCodexOnPath(path)).toBe(exe)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
