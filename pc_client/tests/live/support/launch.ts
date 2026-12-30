import type { Conversation } from '../../../src/shared/models/conversation'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { once } from 'node:events'
import { config } from '../../../src/core/client_config'
import { startTestTeam } from './team'
import { mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadLiveEnv, prepareStore, tempCwd } from './codex_test_env'

export type LiveApp = {
  app: ElectronApplication
  close: () => Promise<void>
  page: Page
  cwd: string
  storeRoot: string
  wireLog: string
  team: Awaited<ReturnType<typeof startTestTeam>>
}

export async function launchLiveApp(opts: {
  cwd?: string
  space?: number
  files?: Record<string, string>
  history?: (cwd: string, origin: string) => Conversation[]
}): Promise<LiveApp> {
  const env = loadLiveEnv()
  const cwd = opts.cwd ?? tempCwd('pc_live_cwd_')
  mkdirSync(cwd, { recursive: true })
  if (opts.files) {
    const { writeFileSync } = await import('node:fs')
    for (const [name, contents] of Object.entries(opts.files)) {
      const path = join(cwd, name)
      mkdirSync(join(path, '..'), { recursive: true })
      writeFileSync(path, contents, 'utf8')
    }
  }
  const team = await startTestTeam(opts.space)
  const storeRoot = prepareStore(cwd, env, team.base)
  const keyFile = join(storeRoot,'mcp.key')
  writeFileSync(keyFile, team.key)
  const profile = join(storeRoot,config.storage.desktop)
  writeFileSync(profile,JSON.stringify({...JSON.parse(readFileSync(profile,'utf8')),
    ...(opts.history && {conversations:opts.history(cwd,team.base)}),
    ontology:{bridgeUrl:team.base,keyFile}}))
  const wireLog = join(storeRoot, 'wire.log')
  const cleanup = () => {
    team.close()
    rmSync(join(storeRoot, config.storage.legacy), { force: true })
    rmSync(join(storeRoot, config.storage.desktop), { force: true })
  }
  const app = await electron
    .launch({
      args: ['.', '--user-data-dir=' + join(storeRoot, 'electron-profile')],
      cwd: join(__dirname, '../../..'),
      env: {
        ...process.env,
        PC_CLIENT_STORE_ROOT: storeRoot,
        PC_CLIENT_CONFIG_DIR: storeRoot,
        CODEX_WIRE_LOG: wireLog,
      },
    })
    .catch((error) => {
      cleanup()
      throw error
    })
  const child = app.process()
  const exited = once(child, 'exit').then(([code]) => {
    // Windows 下子进程可能继承管道。Electron 退出后释放管道，让 Playwright 收到 close。
    for (const pipe of child.stdio) pipe?.destroy()
    cleanup()
    return code
  })
  async function close() {
    const win = app.windows()[0]
    if (win && !win.url().startsWith('data:'))
      await win.evaluate(() => {
        void window.api.close()
      }).catch(error => {
        // 窗口可能在 evaluate 返回前已销毁，退出状态仍由下方子进程校验。
        if (!win.isClosed()) throw error
      })
    else if (child.exitCode === null) await app.close()
    const code = await exited
    if (code !== 0) throw Error('Electron 异常退出，退出码 ' + code)
  }
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1280, height: 720 })
    page.setDefaultTimeout(30000)
    if (page.url().startsWith('data:')) throw Error('测试客户端启动失败，请检查模型配置')
    await page.getByRole('button', { name: '登录', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('用户名').fill('tester')
    await dialog.getByLabel('密码', { exact: true }).fill('local-test')
    await dialog.getByRole('button', { name: '登录', exact: true }).click()
    await page.getByLabel('对话消息').waitFor()
    return { app, close, page, cwd, storeRoot, wireLog, team }
  } catch (error) {
    await close()
    throw error
  }
}

export async function sendTask(page: Page, text: string): Promise<void> {
  const box = page.getByLabel('对话消息')
  await box.fill(text)
  await box.press('Enter', { timeout: 60000 })
  await page.locator('.working').waitFor({ timeout: 60000 })
}

export async function waitTurnDone(page: Page): Promise<void> {
  await page.locator('.working').waitFor({ state: 'hidden', timeout: 240000 })
}
