import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { config, serviceUrl } from '../../../src/core/client_config'
import { appRootDir } from '../../../src/core/local_store'

export function desktopConnection() {
  const file = join(appRootDir(), config.storage.desktop)
  const { cloudBaseUrl, ontology } = JSON.parse(readFileSync(file, 'utf8'))
  if (!ontology?.bridgeUrl || !ontology.keyFile) throw Error('请先在本机设置独立 MCP 服务')
  return { base: serviceUrl(cloudBaseUrl), bridge: { bridgeUrl: serviceUrl(ontology.bridgeUrl), keyFile: String(ontology.keyFile) } }
}
