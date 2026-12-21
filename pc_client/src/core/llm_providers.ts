import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { LlmProvider } from '../shared/models/llm_provider'
import { hasKey, supportsCodex } from '../shared/models/llm_provider'

export const talkwebProviderId = 'talkweb'
export const deepseekProviderId = 'deepseek'

export function builtinTalkweb(apiKey = '', model = 'gpt-6.3-astra'): LlmProvider {
  return {
    id: talkwebProviderId,
    name: 'Talkweb',
    baseUrl: 'https://llm.talkweb.com.cn/v1',
    apiKey,
    defaultModel: model || 'gpt-6.3-astra',
    wireApi: 'responses',
    envKey: 'NAR_API_KEY',
    builtin: true,
  }
}

export function builtinDeepseek(apiKey = '', model = 'deepseek-flash'): LlmProvider {
  return {
    id: deepseekProviderId,
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    apiKey,
    defaultModel: model || 'deepseek-flash',
    wireApi: 'responses',
    envKey: 'DEEPSEEK_API_KEY',
    builtin: true,
  }
}

export function defaultProviders(): LlmProvider[] {
  return [builtinTalkweb(), builtinDeepseek()]
}

export function mergeProviders(saved: LlmProvider[]): LlmProvider[] {
  const byId = new Map(saved.filter((p) => p.id).map((p) => [p.id, p]))
  const out: LlmProvider[] = []
  for (const builtin of defaultProviders()) {
    const existing = byId.get(builtin.id)
    byId.delete(builtin.id)
    if (!existing) {
      out.push(builtin)
      continue
    }
    const baseUrl =
      builtin.id === deepseekProviderId || !existing.baseUrl.trim()
        ? builtin.baseUrl
        : existing.baseUrl
    out.push({
      ...builtin,
      baseUrl,
      apiKey: existing.apiKey,
      defaultModel: existing.defaultModel.trim() || builtin.defaultModel,
    })
  }
  for (const custom of byId.values()) out.push(custom)
  return out
}

export function findProvider(providers: LlmProvider[], id?: string | null): LlmProvider | null {
  if (!id) return null
  return providers.find((p) => p.id === id) ?? null
}

export function resolveCodexProvider(
  providers: LlmProvider[],
  activeId?: string | null,
): LlmProvider | null {
  const active = findProvider(providers, activeId)
  if (active && supportsCodex(active)) return active
  return providers.find((p) => supportsCodex(p) && hasKey(p)) ?? providers.find(supportsCodex) ?? null
}

export function modelsForProvider(provider: LlmProvider | null, catalog: string[]): string[] {
  if (!provider) return []
  const models = catalog.filter(Boolean)
  if (provider.defaultModel && !models.includes(provider.defaultModel)) {
    return [provider.defaultModel, ...models]
  }
  return models.length > 0 ? models : provider.defaultModel ? [provider.defaultModel] : []
}

function tomlString(value: string): string {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

export function syncCodexHomeConfig(opts: {
  homePath: string
  providers: LlmProvider[]
  codexProvider: LlmProvider | null
}): void {
  const home = opts.homePath.trim()
  if (!home) return
  const file = join(home, 'config.toml')
  mkdirSync(dirname(file), { recursive: true })
  const projects: string[] = []
  if (existsSync(file)) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)
    let collecting = false
    let buf: string[] = []
    for (const line of lines) {
      if (line.startsWith('[projects.')) {
        if (collecting && buf.length) projects.push(buf.join('\n'))
        collecting = true
        buf = [line]
        continue
      }
      if (collecting) {
        if (line.startsWith('[') && !line.startsWith('[projects.')) {
          projects.push(buf.join('\n'))
          buf = []
          collecting = false
        } else buf.push(line)
      }
    }
    if (collecting && buf.length) projects.push(buf.join('\n'))
  }
  if (projects.length === 0) {
    projects.push("[projects.'d:\\\\code\\\\codex_harness']\ntrust_level = \"trusted\"")
    projects.push("[projects.'d:\\\\code\\\\codex_harness_client']\ntrust_level = \"trusted\"")
  }
  const responses = opts.providers.filter(supportsCodex)
  const active = opts.codexProvider ?? responses[0] ?? null
  const model = active?.defaultModel.trim() || 'gpt-6.3-astra'
  const providerId = active?.id ?? talkwebProviderId
  const lines = [
    '# 由客户端模型提供商管理同步 —— 勿与官方 %USERPROFILE%\\.codex 混用',
    '# Key 经启动子进程环境变量注入，不写进本文件。',
    '',
    `model = ${tomlString(model)}`,
    `model_provider = ${tomlString(providerId)}`,
    'web_search = "live"',
    '',
    '[features]',
    'standalone_web_search = true',
    '',
  ]
  for (const provider of responses) {
    lines.push(`[model_providers.${provider.id}]`)
    lines.push(`name = ${tomlString(provider.name)}`)
    lines.push(`base_url = ${tomlString(provider.baseUrl)}`)
    lines.push(`env_key = ${tomlString(provider.envKey)}`)
    lines.push('wire_api = "responses"')
    lines.push('supports_standalone_web_search = true')
    lines.push('')
  }
  for (const block of projects) {
    lines.push(block.trim())
    lines.push('')
  }
  writeFileSync(file, lines.join('\n'), 'utf8')
}
