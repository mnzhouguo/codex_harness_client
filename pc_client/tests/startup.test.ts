import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { AppStore } from '../src/main/app_store'

it.each(['docx', 'pdf', 'mp4', 'md'])('restores a %s preview without copying binary data into the snapshot', (ext) => {
  const root = mkdtempSync(join(tmpdir(), 'workbench-'))
  try {
    const file = join(root, 'preview.' + ext)
    writeFileSync(file, 'preview contents')
    writeFileSync(join(root, 'mvp_chat_state_v2.json'), JSON.stringify({ workDirectory: root, openFilePath: file }))
    const store = new AppStore({ storeRoot: root })
    store.load()
    expect(store.snapshot()).toMatchObject({
      openDocumentPath: file,
      openDocumentText: ext === 'md' ? 'preview contents' : '',
    })
    expect(store.readWorkspaceFileBase64(file)).toBe(Buffer.from('preview contents').toString('base64'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
