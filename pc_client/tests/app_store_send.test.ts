import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AppStore } from '../src/main/app_store'

describe('app_store_send', () => {
  it('refuses send when cwd is missing', async () => {
    const store = new AppStore({ storeRoot: mkdtempSync(join(tmpdir(), 'app-')) })
    store.load()
    store.workDirectory = ''
    const conv = store.active()
    if (conv) conv.cwd = ''
    await expect(store.sendUserMessage('你好')).rejects.toThrow(/工作目录/)
  })

  it('refuses knowledge base path as cwd', async () => {
    const root = mkdtempSync(join(tmpdir(), 'app-'))
    const store = new AppStore({ storeRoot: root })
    store.load()
    store.workDirectory = root
    store.knowledgeBaseLabel = root
    await expect(store.sendUserMessage('你好')).rejects.toThrow(/知识库/)
  })
})
