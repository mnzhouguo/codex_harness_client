import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'

export function rdTool(
  root: string,
  cwd: string,
  name: 'project_query' | 'build_hap' | 'verify_hap',
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const node = process.versions.electron ? process.env.WORK_NODE_EXE || 'node' : process.execPath
    const child = spawn(node, [join(root.replace('app.asar', 'app.asar.unpacked'), 'tools.mjs')], {
      cwd,
      windowsHide: true,
      timeout: 320000,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) =>
            /^(PATH|TEMP|TMP|LOCALAPPDATA|APPDATA|SYSTEMROOT|USERPROFILE|JAVA_HOME|DEVECO_SDK_HOME|OHOS_SDK_HOME|WORK_HVIGOR_JS)$/i.test(
              key,
            ),
          ),
        ),
        WORK_BUILD_GRANTED: name === 'build_hap' ? 'yes' : 'no',
      },
    })
    let result = ''
    child.on('error', reject)
    child.stdin.on('error', reject)
    child.stdout.on('data', (data) => {
      result += data
    })
    child.stderr.resume()
    child.on('close', () => {
      try {
        const response = JSON.parse(result.trim().split('\n').at(-1)!)
        if (response.error) throw Error(response.error.message)
        resolve(JSON.parse(response.result.content[0].text))
      } catch (error) {
        reject(error)
      }
    })
    child.stdin.end(
      [
        {
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'work', version: '1' },
          },
        },
        { method: 'notifications/initialized' },
        { id: 2, method: 'tools/call', params: { name, arguments: {} } },
      ]
        .map((request) => JSON.stringify({ jsonrpc: '2.0', ...request }))
        .join('\n') + '\n',
    )
  })
}

export function skillText(root: string, name: string) {
  if (!['device-review', 'arkui-adapt', 'goal-plan', 'ui-review'].includes(name)) throw Error('未知技能')
  return readFileSync(join(root, 'skills', name, 'SKILL.md'), 'utf8')
    .split('---')
    .at(-1)!
    .trim()
}
