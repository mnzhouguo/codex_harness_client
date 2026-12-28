import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join, relative, resolve } from 'node:path'
import type { LlmProvider } from '../shared/models/llm_provider'
import { supportsCodex } from '../shared/models/llm_provider'

import { config } from './client_config'

export function findProvider(providers: LlmProvider[], id?: string | null): LlmProvider | null {
  if (!id) return null
  return providers.find((p) => p.id === id) ?? null
}

export function resolveCodexProvider(
  providers: LlmProvider[],
  activeId?: string | null,
): LlmProvider | null {
  const active = findProvider(providers, activeId)
  return active && supportsCodex(active) ? active : null
}

export function modelsForProvider(provider: LlmProvider | null, catalog: string[]): string[] {
  if (!provider) return []
  const models = (catalog.length ? catalog : provider.models ?? []).filter(Boolean)
  if (provider.defaultModel && !models.includes(provider.defaultModel)) {
    return [provider.defaultModel, ...models]
  }
  return models.length > 0 ? models : provider.defaultModel ? [provider.defaultModel] : []
}

const tomlString = (value: string) => JSON.stringify(value)

export function syncCodexHomeConfig(opts: {
  homePath: string
  providers: LlmProvider[]
  codexProvider: LlmProvider | null
  webSearch?: boolean
}): void {
  const home = opts.homePath.trim()
  if (!home) return
  const personal = join(os.homedir(), '.codex')
  const canonical = (path: string) => existsSync(path) ? realpathSync(path) : resolve(path)
  if (relative(canonical(home), canonical(personal)) === '') {
    throw new Error('CODEX_HOME 不能使用个人 .codex 目录')
  }
  const active = opts.codexProvider
  if (!active || !active.defaultModel.trim() || !supportsCodex(active))
    throw Error('请在「设置 → 模型配置」中设置默认模型')
  const file = join(home, 'config.toml')
  mkdirSync(home, { recursive: true })
  const responses = opts.providers.filter(supportsCodex)
  const extras = new Map(responses.map(p => ['model_providers.' + p.id, [] as string[]]))
  const retained: string[] = []
  const features: string[] = []
  let section = ''
  // Only replace the app-managed keys. Preserve user tables (including explicit project trust).
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const header = /^\s*\[\[?([^\]]+)\]/.exec(line)
      if (header) section = header[1].trim()
      const extra = extras.get(section)
      if (extra) {
        if (!header && !/^\s*(name|base_url|env_key|wire_api|supports_standalone_web_search)\s*=/.test(line))
          extra.push(line)
        continue
      }
      if (section === 'features') {
        if (!header && !/^\s*standalone_web_search\s*=/.test(line)) features.push(line)
      } else if (section || !/^\s*(model|model_provider|web_search)\s*=/.test(line)) {
        if (!section && /^\s*(# 由客户端模型提供商|# Key 经启动)/.test(line)) continue
        retained.push(line)
      }
    }
  }
  const model = active.defaultModel.trim()
  const providerId = active.id
  const search = config.policy.allowWebSearch && !!opts.webSearch
  const boundary = retained.findIndex(line => /^\s*\[/.test(line))
  const root = retained.splice(0, boundary < 0 ? retained.length : boundary).join('\n').trim()
  const lines = [
    ...(root ? [root] : []),
    '# 由客户端模型提供商管理同步 —— 勿与官方 %USERPROFILE%\\.codex 混用',
    '# Key 经启动子进程环境变量注入，不写进本文件。',
    '',
    `model = ${tomlString(model)}`,
    `model_provider = ${tomlString(providerId)}`,
    search ? 'web_search = "live"' : 'web_search = "disabled"',
    '',
    '[features]',
    'standalone_web_search = ' + search,
    features.join('\n').trim(),
    '',
  ]
  for (const provider of responses) {
    lines.push(`[model_providers.${provider.id}]`)
    lines.push(`name = ${tomlString(provider.name)}`)
    lines.push(`base_url = ${tomlString(provider.baseUrl)}`)
    lines.push(`env_key = ${tomlString(provider.envKey)}`)
    lines.push('wire_api = "responses"')
    lines.push('supports_standalone_web_search = ' + search)
    const extra = extras.get('model_providers.' + provider.id)?.join('\n').trim()
    if (extra) lines.push(extra)
    lines.push('')
  }
  if (retained.length) lines.push(retained.join('\n').trim(), '')
  writeFileSync(file, lines.join('\n'), 'utf8')
}
