import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { startTestTeam } from './team'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { loadLiveEnv, prepareStore, tempCwd } from './codex_test_env'

export type LiveApp = {
  app: ElectronApplication
  page: Page
  cwd: string
  storeRoot: string
  wireLog: string
}

export async function launchLiveApp(opts: {
  cwd?: string
  files?: Record<string, string>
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
  const team = await startTestTeam()
  const storeRoot = prepareStore(cwd, env, team.base)
  const wireLog = join(storeRoot, 'wire.log')
  const cleanup = () => {
    team.close()
    rmSync(join(storeRoot, 'mvp_chat_state_v2.json'), { force: true })
  }
  const app = await electron.launch({
    args: ['.'],
    cwd: join(__dirname, '../../..'),
    env: {
      ...process.env,
      PC_CLIENT_STORE_ROOT: storeRoot,
      CODEX_WIRE_LOG: wireLog,
    },
  }).catch(error => {
    cleanup()
    throw error
  })
  app.once('close', cleanup)
  try {
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 720 })
  page.setDefaultTimeout(15000)
  await page.getByRole('button', { name: '登录' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('用户名').fill('tester')
  await dialog.getByLabel('密码', { exact: true }).fill('local-test')
  await dialog.getByRole('button', { name: '登录' }).click()
  await page.getByLabel('对话消息').waitFor()
  return { app, page, cwd, storeRoot, wireLog }
  } catch (error) {
    await app.close()
    throw error
  }
}

export async function sendTask(page: Page, text: string): Promise<void> {
  const box = page.locator('textarea').first()
  await box.fill(text)
  await box.press('Enter')
}

export async function waitTurnDone(page: Page): Promise<void> {
  await page.getByText('正在工作').waitFor({ timeout: 60000 }).catch(() => undefined)
  await page.waitForFunction(() => {
    const working = [...document.querySelectorAll('.working')].some((n) => n.textContent?.includes('正在工作'))
    return !working
  }, undefined, { timeout: 240000 })
  await page.waitForTimeout(800)
}
