import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LocalStore, clearResidualRunning } from '../src/core/local_store'

describe('local_store', () => {
  it('writes atomically via temp file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'store-'))
    const store = LocalStore.open('mvp_chat_state_v2.json', dir)
    store.write('{"ok":true}')
    expect(readFileSync(join(dir, 'mvp_chat_state_v2.json'), 'utf8')).toBe('{"ok":true}')
  })

  it('clears residual running flags', () => {
    const convs = clearResidualRunning([{ messages: [{ running: true }] }])
    expect(convs[0].messages![0].running).toBe(false)
  })
})
