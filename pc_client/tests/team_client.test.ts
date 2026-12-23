import { expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamClient } from '../src/main/team_client'

it('keeps canceled, substituted and stale selections on this machine', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'work-consent-'))
  const path = join(folder, 'report.txt')
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('unexpected upload'))
  try {
    const client = new TeamClient('http://localhost:3780', 1)
    const context = { project: 'p', rev: 1, kind: 'evidence' }
    writeFileSync(path, 'version A')
    const inspect = () => client.request({ ...context, op: 'inspect', path })
    const { digest } = await inspect()
    const upload = { ...context, op: 'upload', confirm: true, digest }
    await client.request({ ...context, op: 'discard' })
    await expect(client.request(upload)).rejects.toThrow('过期')
    await inspect()
    await expect(client.request({ ...upload, rev: 2 })).rejects.toThrow('过期')
    await expect(client.request({ ...upload, project: 'other' })).rejects.toThrow('过期')
    writeFileSync(path, 'version B')
    await expect(client.request(upload)).rejects.toThrow('文件已变化')
    await expect(client.request({ ...context, op: 'inspect', path: path + '.p12' })).rejects.toThrow('仅支持')
    expect(network).not.toHaveBeenCalled()
  } finally {
    network.mockRestore()
    rmSync(folder, { recursive: true, force: true })
  }
})
