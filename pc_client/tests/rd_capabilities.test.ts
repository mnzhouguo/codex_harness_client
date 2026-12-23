import { expect, it } from 'vitest'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { rdTool, skillText } from '../src/main/rd_tools'
import { RuntimeManager } from '../src/main/runtime_manager'
import { LocalStore } from '../src/core/local_store'
import { defaultCodexBinaryPath, resolveDefaultCodexHomePath } from '../src/core/path_defaults'
import type { Conversation } from '../src/shared/models/conversation'

const root = resolve('src/assets/rd')
const sample = resolve('../samples/harmony-layout')
const read = (path: string) => readFileSync(path, 'utf8')
it('keeps the desktop UI rules in the design expert and review skill', () => {
  const expert = JSON.parse(read(join(root, 'experts.json'))).design
  for (const prompt of [expert, skillText(root, 'ui-review')]) {
    expect(prompt).toContain('100% 按 WorkBuddy 桌面端实现')
    expect(prompt).toContain('不考虑手机端')
  }
})

it('loads the pilot skills and queries the real sample with the local MCP tool', async () => {
  const info = await rdTool(root, sample, 'project_query')
  expect(info).toMatchObject({ entry: true, build: true })
  for (const name of ['ui-review', 'goal-plan', 'arkui-adapt', 'device-review'])
    expect(skillText(root, name).length).toBeGreaterThan(15)
  if (!info.toolchain) await expect(rdTool(root, sample, 'build_hap')).rejects.toThrow('WORK_HVIGOR_JS')
})

const review = process.env.WORK_LIVE === 'review'
if (review || process.env.WORK_LIVE === 'yes')
  it('overlaps independent real Codex threads with different experts and skills', async () => {
    const cfg = JSON.parse(LocalStore.open('mvp_chat_state_v2.json').read() ?? '{}')
    const settings = {
      binary: defaultCodexBinaryPath(),
      home: resolveDefaultCodexHomePath(),
      providers: cfg.llmProviders,
    }
    const experts = JSON.parse(read(join(root, 'experts.json')))
    const knowledge = read(join(root, 'knowledge.md'))
    const make = (skill: string, role: string): Conversation => {
      const cwd = mkdtempSync(join(tmpdir(), 'work-sample-'))
      cpSync(sample, cwd, {
        recursive: true,
        filter: (source) =>
          !/(?:\.p12|\.p7b|\.cer|local\.properties|oh_modules|\.idea|[\\/]build)$/.test(source),
      })
      return {
        id: randomUUID(),
        workspaceId: 1,
        origin: 'local',
        ownerId: 'test',
        messages: [],
        title: role,
        updatedAt: new Date().toISOString(),
        threadId: null,
        engine: 'codex',
        environment: {
          cwd,
          providerId: cfg.activeProviderId || 'talkweb',
          model: cfg.codexModel,
          knowledgeBaseLabel: '',
          expertRole: role,
          expertSystemPrompt: experts[role],
          expertSkillRoots: [join(root, 'skills', skill)],
        },
      }
    }
    const a = review ? make('ui-review', 'design') : make('arkui-adapt', 'adapt')
    const b = review ? make('goal-plan', 'planner') : make('device-review', 'test')
    let overlap = false
    const manager = new RuntimeManager(resolve('src/assets/prompts/protocol.txt'), () => {
      if (a.threadId && b.threadId && manager.targetFor(a.id) && manager.targetFor(b.id)) overlap = true
    })
    const run = async (chat: Conversation, prompt: string) => {
      const start = Date.now()
      const info = await rdTool(root, chat.environment.cwd, 'project_query')
      expect(info.entry).toBe(true)
      await manager.execute(
        chat,
        settings,
        prompt,
        [],
        async () => JSON.stringify({ info, knowledge }),
        () => {},
      )
      console.log(chat.title, chat.threadId, start, Date.now())
    }
    const timeout = setTimeout(() => {
      void manager.dispose()
    }, 175000)
    try {
      const results = await Promise.allSettled(
        review
          ? [
              run(
                a,
                skillText(root, 'ui-review') +
                  ' 评审方案：员工在本地选包，展示文件名、摘要、接收人，可选保留本地或确认共享。仅根据此描述输出最重要的一项共享风险和复测步骤。不要访问文件或执行工具。',
              ),
              run(
                b,
                skillText(root, 'goal-plan') +
                  ' 目标是复核按钮文案加长后横屏不遮挡，请给出含真机验证的简短计划。不要访问文件或执行工具。',
              ),
            ]
          : [
              run(
                a,
                skillText(root, 'arkui-adapt') +
                  ' 只修改 entry/src/main/ets/pages/Index.ets 修复横屏遮挡，禁止其他改动，不调用构建和网络。',
              ),
              run(
                b,
                skillText(root, 'device-review') +
                  ' 只输出一份横屏和竖屏验收清单，不读取或修改文件，不执行工具。',
              ),
            ],
      )
      for (const result of results) if (result.status === 'rejected') throw result.reason
      expect(overlap).toBe(true)
      expect(a.threadId).not.toBe(b.threadId)
      const page = 'entry/src/main/ets/pages/Index.ets'
      expect(read(join(b.environment.cwd, page))).toEqual(read(join(sample, page)))
      if (review) {
        expect(read(join(a.environment.cwd, page))).toEqual(read(join(sample, page)))
        for (const chat of [a, b]) {
          const content = chat.messages
            .filter((m) => m.kind === 'assistantText')
            .map((m) => m.text)
            .join('')
          expect(content).toContain(chat === a ? '共享' : '真机')
          console.log(content.slice(0, 350))
        }
        return
      }
      expect(read(join(a.environment.cwd, page))).not.toEqual(read(join(sample, page)))
      expect(b.messages.some((m) => m.kind === 'assistantText' && m.text.includes('横屏'))).toBe(true)
    } finally {
      clearTimeout(timeout)
      await manager.dispose()
      for (const chat of [a, b]) rmSync(chat.environment.cwd, { recursive: true, force: true })
    }
  }, 200000)
