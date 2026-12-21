import { mkdtempSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { archiveChatFiles } from '../src/core/chat_attachments'

describe('chat_attachments', () => {
  it('copies files under cwd attachments dir', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'cwd-'))
    const src = join(cwd, 'a.txt')
    writeFileSync(src, 'hi')
    const paths = archiveChatFiles(cwd, 'c1', [src])
    expect(paths[0]).toContain('.chat-attachments')
    expect(existsSync(paths[0])).toBe(true)
  })
})
