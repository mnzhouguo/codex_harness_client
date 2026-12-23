import { readFileSync, existsSync, readdirSync, statSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve, relative, isAbsolute } from 'node:path'
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'

const root = realpathSync(process.cwd())
const tools = [
  ['project_query', '核对当前授权的鸿蒙工程和构建工具'],
  ['build_hap', '在当前授权工程构建 entry 模块'],
  ['verify_hap', '核对当前输出安装包摘要'],
]
const entry = 'entry/src/main/ets/pages/Index.ets'
function checked(path) {
  const result = realpathSync(resolve(root, path))
  const rel = relative(root, result)
  if (isAbsolute(rel) || rel.startsWith('..')) throw Error('超出授权工程')
  return result
}
function call(name) {
  const hvigor = process.env.WORK_HVIGOR_JS
  if (name === 'project_query')
    return {
      entry: existsSync(entry),
      build: existsSync('build-profile.json5'),
      toolchain: !!hvigor && isAbsolute(hvigor) && existsSync(hvigor),
    }
  if (!existsSync(entry) || !existsSync('build-profile.json5')) throw Error('缺少 Stage 工程或 ArkTS 入口')
  checked(entry)
  checked('build-profile.json5')
  const started = Date.now()
  if (name === 'build_hap') {
    if (process.env.WORK_BUILD_GRANTED !== 'yes') throw Error('未授权本次构建')
    if (!hvigor || !isAbsolute(hvigor) || !existsSync(hvigor)) throw Error('未配置 WORK_HVIGOR_JS')
    const result = spawnSync(
      process.execPath,
      [hvigor, '--mode', 'module', '-p', 'module=entry@default', 'assembleHap', '--no-daemon'],
      { cwd: root, windowsHide: true, encoding: 'utf8', timeout: 300000, maxBuffer: 8 * 1024 * 1024 },
    )
    if (result.status !== 0)
      throw Error('构建失败 ' + (result.stderr || result.stdout || result.error?.message || '').slice(-1200))
  } else if (name !== 'verify_hap') throw Error('工具不在允许范围')
  const out = checked('entry/build/default/outputs/default')
  const files = readdirSync(out).filter((f) => f.endsWith('-signed.hap'))
  if (files.length !== 1) throw Error('未找到唯一签名 HAP，请检查本地测试签名')
  const path = checked(join(out, files[0]))
  if (name === 'build_hap' && statSync(path).mtimeMs < started)
    throw Error('构建没有生成新的签名包，请检查构建产物和增量缓存')
  return {
    name: files[0],
    size: statSync(path).size,
    digest: createHash('sha256').update(readFileSync(path)).digest('hex'),
  }
}
for await (const line of createInterface({ input: process.stdin })) {
  let id
  try {
    const msg = JSON.parse(line)
    id = msg.id
    if (id === undefined) continue
    let result
    if (msg.method === 'initialize')
      result = {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'harmony-delivery', version: '1.0.0' },
      }
    else if (msg.method === 'tools/list')
      result = {
        tools: tools.map(([name, description]) => ({
          name,
          description,
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        })),
      }
    else if (msg.method === 'tools/call')
      result = { content: [{ type: 'text', text: JSON.stringify(call(msg.params.name)) }] }
    else throw Error('不支持的请求')
    console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
  } catch (error) {
    console.log(
      JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code: -32000, message: error.message } }),
    )
  }
}
