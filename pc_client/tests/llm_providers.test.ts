import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  builtinDeepseek,
  builtinTalkweb,
  mergeProviders,
  modelsForProvider,
  resolveCodexProvider,
  syncCodexHomeConfig,
} from '../src/core/llm_providers'

describe('llm_providers', () => {
  it('models come from current provider only', () => {
    const provider = builtinTalkweb('k', 'gpt-6.3-astra')
    expect(modelsForProvider(provider, ['gpt-6.3-astra', 'other'])).toContain('gpt-6.3-astra')
  })

  it('rejects non-responses provider for Codex start', () => {
    const chatOnly = { ...builtinTalkweb('k'), wireApi: 'chat' }
    const resolved = resolveCodexProvider([chatOnly], chatOnly.id)
    expect(resolved?.wireApi === 'responses' || resolved == null).toBe(true)
    expect(resolved?.id === chatOnly.id && resolved.wireApi !== 'responses').toBe(false)
  })

  it('does not send to another provider when the selected provider is missing', () => {
    expect(resolveCodexProvider([builtinTalkweb('k')], 'removed')).toBeNull()
  })

  it('merges builtin providers', () => {
    const merged = mergeProviders([])
    expect(merged.map((p) => p.id)).toEqual(['talkweb', 'deepseek'])
  })

  it('rejects personal Codex home before writing config', () => {
    const user = mkdtempSync(join(tmpdir(), 'pc_user_'))
    const home = vi.spyOn(os, 'homedir').mockReturnValue(user)
    try {
      const homePath = join(user, '.codex')
      expect(() => syncCodexHomeConfig({ homePath, providers: [], codexProvider: null })).toThrow('个人 .codex')
    } finally {
      home.mockRestore()
      rmSync(user, { recursive: true })
    }
  })

  it('syncs live standalone web search into Codex home', ({ onTestFinished }) => {
    const home = mkdtempSync(join(tmpdir(), 'pc_codex_home_'))
    onTestFinished(() => rmSync(home, { recursive: true }))
    const deepseek = builtinDeepseek('k')
    syncCodexHomeConfig({
      homePath: home,
      providers: [builtinTalkweb('k'), deepseek],
      codexProvider: deepseek,
    })
    const toml = readFileSync(join(home, 'config.toml'), 'utf8')
    expect(toml).toContain('web_search = "live"')
    expect(toml).toContain('standalone_web_search = true')
    expect(toml).toContain('supports_standalone_web_search = true')
    expect(toml).not.toContain('api_key')
    expect(toml).not.toContain('[projects.')
  })
})
