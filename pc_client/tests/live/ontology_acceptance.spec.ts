import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import { once } from 'node:events'

test('指定项目的登录员工通过桌面 Codex 预览、事务验证及跨会话复查', async () => {
  test.skip(!process.env.MCP_SMOKE && process.env.ONTOLOGY_ACCEPT_REAL !== '1', '需要本机登录及真实模型授权')
  const child = spawn(process.execPath, ['scripts/ontology-desktop.mjs', '--acceptance'], {
    windowsHide: true,
    env: { ...process.env, FORCE_COLOR: '0', GIT_ALLOW_PROTOCOL: 'file' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let stdout = ''
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    stdout += text
    for (const line of text.split('\n')) {
      if (/^(project |independent |expert |rollback |diagnostic|scope|schedule|worker|view|match|cross-thread|persistent receipts)/.test(line)) console.log(line)
    }
  })
  const [code] = await once(child, 'close')
  expect(code).toBe(0)
  stdout = stripVTControlCharacters(stdout)
  if (process.env.MCP_SMOKE) {
    expect(stdout).toContain('project ')
    if (process.env.MCP_SMOKE === 'live') {
      expect(stdout).toContain('independent ')
      expect(stdout).toContain('expert ')
      expect(stdout).toContain('answer true file true')
    }
    return
  }
  expect(stdout).toContain('worker 5 repeat 0')
  expect(stdout).toContain('cross-thread denied, rollback digest restored')
})
