import { describe, expect, it } from 'vitest'
import { detectDefaultCodexBinaryPath } from '../src/core/path_defaults'

describe('path_defaults', () => {
  it('does not use where/which and prefers existing candidate', () => {
    const found = detectDefaultCodexBinaryPath({
      exists: (path) => path.includes('codex_harness') && path.endsWith('debug\\codex.exe'),
      cwd: 'D:\\code\\codex_harness_client\\pc_client',
      installRoot: 'C:\\app',
    })
    expect(found).toContain('codex.exe')
    expect(detectDefaultCodexBinaryPath.toString()).not.toMatch(/where|which/)
  })
})
