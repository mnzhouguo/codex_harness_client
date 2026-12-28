import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { testProviders } from './fixtures/providers'
import os from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  modelsForProvider,
  resolveCodexProvider,
  syncCodexHomeConfig,
} from '../src/core/llm_providers'

function firstProvider(apiKey: string, defaultModel = testProviders()[0].defaultModel) {
  return { ...testProviders()[0], apiKey, defaultModel }
}
const secondProvider = (apiKey: string) => ({ ...testProviders()[1], apiKey })

describe('llm_providers', () => {
  it('models come from current provider only', () => {
    const provider = firstProvider('k', 'alpha-model')
    expect(modelsForProvider(provider, ['alpha-model', 'other'])).toContain('alpha-model')
  })

  it('rejects non-responses provider for Codex start', () => {
    const chatOnly = { ...firstProvider('k'), wireApi: 'chat' }
    const resolved = resolveCodexProvider([chatOnly], chatOnly.id)
    expect(resolved?.wireApi === 'responses' || resolved == null).toBe(true)
    expect(resolved?.id === chatOnly.id && resolved.wireApi !== 'responses').toBe(false)
  })

  it('does not send to another provider when the selected provider is missing', () => {
    expect(resolveCodexProvider([firstProvider('k')], 'removed')).toBeNull()
  })

  it('never generates a provider implicitly', ({ onTestFinished }) => {
    const homePath = mkdtempSync(join(tmpdir(), 'pc_empty_'))
    onTestFinished(() => rmSync(homePath, { recursive: true }))
    expect(() => syncCodexHomeConfig({ homePath, providers: testProviders(), codexProvider: null })).toThrow('设置')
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
    const second = secondProvider('k')
    syncCodexHomeConfig({
      homePath: home,
      providers: [firstProvider('k'), second],
      codexProvider: second,
      webSearch: true,
    })
    const toml = readFileSync(join(home, 'config.toml'), 'utf8')
    expect(toml).toContain('web_search = "live"')
    expect(toml).toContain('standalone_web_search = true')
    expect(toml).toContain('supports_standalone_web_search = true')
    expect(toml).not.toContain('api_key')
    expect(toml).not.toContain('[projects.')
  })
})
