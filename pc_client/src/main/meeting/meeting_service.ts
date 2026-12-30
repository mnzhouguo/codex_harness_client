import { tmpdir } from 'node:os'
import { mkdtempSync, rmdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { Conversation } from '../../shared/models/conversation'
import type { RuntimeManager } from '../runtime/runtime_manager'
import type { SettingsService } from '../settings/settings_service'
import type { Brainstorms } from './brainstorms'
import { loadBrainstormSkill } from './brainstorm_skill'
import { parseMinutesJson } from './brainstorm_codex_summarizer'

export function summarizeMeeting(
  meetings: Brainstorms,
  id: unknown,
  ownerId: string,
  settings: SettingsService,
  runtime: RuntimeManager,
  protocolPath: string,
) {
  return meetings.summarize(id, async (text) => {
    const skill = loadBrainstormSkill(protocolPath)
    const cwd = mkdtempSync(join(tmpdir(), 'brainstorm-'))
    const chat: Conversation = {
      id: randomUUID(),
      ownerId,
      workspaceId: settings.cloudWorkspaceId,
      origin: settings.cloudBaseUrl,
      title: '整理会议纪要',
      engine: 'codex',
      updatedAt: new Date().toISOString(),
      messages: [],
      threadId: null,
      environment: {
        cwd,
        providerId: settings.activeProviderId,
        model: settings.selectedModel,
        expertSkillRoots: [],
        knowledgeBaseLabel: '',
      },
    }
    const timeout = setTimeout(() => {
      const target = runtime.targetFor(chat.id)
      if (target) void runtime.stop(target).catch(() => {})
    }, 120000)
    try {
      await runtime.execute(
        chat,
        { ...settings.runtimeSettings(), meeting: true },
        skill,
        [],
        async () => ({ context: text }),
        () => {},
      )
      const last = chat.messages.at(-1)
      if (last?.kind !== 'assistantText') throw Error('整理中断，请重试')
      return parseMinutesJson(last.text, text)
    } finally {
      clearTimeout(timeout)
      await runtime.releaseChat(chat.id)
      rmdirSync(cwd)
    }
  })
}
