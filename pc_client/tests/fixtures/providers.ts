import type { LlmProvider } from '../../src/shared/models/llm_provider'

export function testProviders(): LlmProvider[] {
  return ['alpha', 'beta'].map(id => ({
    id, name: id.toUpperCase(), defaultModel: id + '-model', baseUrl: 'https://' + id + '.example/v1',
    apiKey: '', envKey: id.toUpperCase() + '_API_KEY', wireApi: 'responses',
  }))
}
