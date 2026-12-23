import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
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

  it('syncs live standalone web search into Codex home', () => {
    const home = mkdtempSync(join(tmpdir(), 'pc_codex_home_'))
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
  })
})
