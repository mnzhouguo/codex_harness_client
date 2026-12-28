export type LlmProvider = {
  id: string
  name: string
  baseUrl: string
  apiKey: string
  defaultModel: string
  wireApi: string
  envKey: string
  catalogPath?: string
  models?: string[]
}

export function supportsCodex(provider: LlmProvider): boolean {
  return provider.wireApi === 'responses'
}

export function hasKey(provider: LlmProvider): boolean {
  return provider.apiKey.trim().length > 0
}
