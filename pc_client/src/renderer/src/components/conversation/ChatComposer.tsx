import { ComposerTools } from './ComposerTools'
import { ArrowUp, ListEnd, Square, X } from 'lucide-react'
import { FollowUpQueue } from './FollowUpQueue'
import { projectSkills, skillLabel } from '@shared/models/project_skills'
import { ApprovalPicker } from './ApprovalPicker'
import { useEffect, useMemo, useState } from 'react'
import { activeConversation, blankDraft, useAppStore } from '../../stores/app_store'
import { cn } from '../../lib/utils'
import { QuotedMessage } from './ReaderLink'
import { TurnPromptPanel } from './TurnPromptPanel'
import { InstalledModelPicker, ModelPicker } from './ModelPicker'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { WorkspaceIcon } from '../ui/WorkspaceIcon'
import { MaterialIcon } from '../ui/MaterialIcon'
import { GroupPicker } from './GroupPicker'

function contextTokens(messages: { text: string }[], draft: string): number {
  const enc = new TextEncoder()
  let bytes = 1 + messages.length + enc.encode(draft).length
  for (const message of messages) bytes += enc.encode(message.text).length
  return Math.ceil(bytes / 3)
}

export function ChatComposer({ expanded = false }: { expanded?: boolean }) {
  const state = useAppStore()
  const { turnRunning: running, pendingPrompt: prompt, runTarget, composerDraft, editDraft, queueFollowUps } = state
  const primary = queueFollowUps ? '排队' : '引导'
  const alternate = queueFollowUps ? '引导' : '排队'
  const conv = activeConversation(state)
  const id = conv?.id ?? ''
  const installed = conv?.codexKernel === 'installed'
  const needsModel = !installed && (!state.selectedModel || !state.llmProviders.some(p => p.id === state.activeProviderId && p.apiKey))
  const project = conv?.environment.project
  const { text, files, error, quotes = [] } = state.drafts[id] ?? blankDraft
  const message = [...quotes, text].filter(Boolean).join('\n\n')
  const [expertMenu, setExpertMenu] = useState(false)
  const [checkingExperts, setCheckingExperts] = useState(false)
  const tokens = useMemo(() => contextTokens(conv?.messages ?? [], message), [conv?.messages, message])

  useEffect(() => {
    if (!id || !composerDraft || running) return
    editDraft(id, { text: [composerDraft, text].filter(Boolean).join('\n') })
    void window.api.saveSettings({ conversationId: id, consumeComposerDraft: true })
  }, [id, composerDraft, running, editDraft])

  useEffect(() => {
    if (!expertMenu) return
    const close = () => {
      setExpertMenu(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', escape)
    }
  }, [expertMenu])

  const [index, setIndex] = useState(0)
  const [dismissed, setDismissed] = useState('')
  const query = text.match(/(?:^|\s)([@/])([^\s「」]*)$/)
  const current = state.work.projects?.find((p) => p.id === project?.projectId)
  const experts = state.work.agents?.filter((a) => project?.expertIds.includes(a.id)) ?? []
  const selectedExpert = conv?.environment.expertEmployeeId
  const unavailable = selectedExpert && !experts.some(a => a.id === selectedExpert)
  const local = project ? state.localWorkspace : undefined
  const localExperts = local?.items.filter(i => i.kind === 'experts') ?? []
  const skills = conv && project
    ? projectSkills(state.work, conv.environment, local)
    : []
  const items: { name: string; value: string; source?: string; description?: string }[] =
    !query || dismissed === text
      ? []
      : (query[1] === '/'
          ? skills.map(skill => ({
              name: skillLabel(skill, skills), value: skill.local ? '本地技能' : '技能',
              source: skill.local ? '本机' : skill.owner ? '专属' : '共享', description: skill.description,
            }))
          : [
              ...(local ? [
                { name: '本机资料', value: local.paths.documents },
                { name: '文档模板', value: local.paths.templates },
                { name: '交付成果', value: local.paths.outputs },
              ] : []),
              ...state.deliveredFiles.map((file) => ({ name: file.basename, value: file.path })),
              ...(current?.knowledge ? [{ name: '项目知识库', value: String(current.knowledge) }] : []),
              ...((current?.tasks ?? []) as { title: string; criteria: string }[]).map((t) => ({
                name: t.title,
                value: t.criteria,
              })),
            ]
        )
          .filter((item) => item.name.toLowerCase().includes(query[2].toLowerCase()))
          .slice(0, query[1] === '/' ? skills.length : 6)
  useEffect(() => {
    document.querySelector('.suggest-list [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  }, [index])
  const pick = (item: (typeof items)[number]) => {
    const token = 'source' in item ? '/' + item.value + '「' + item.name + '」' : '@' + item.name + '「' + item.value + '」'
    editDraft(id, { text: text.slice(0, text.lastIndexOf(query![1])) + token + ' ', error: '' })
    setIndex(0)
    document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
  }
  const toggleExperts = () => {
    setExpertMenu(!expertMenu)
    if (expertMenu || !project || checkingExperts || experts.length) return
    setCheckingExperts(true)
    void window.api.workList()
      .catch(error => editDraft(id, { error: String(error) }))
      .finally(() => setCheckingExperts(false))
  }
  const chooseExpert = (expert: string, localExpert?: string) => {
    setExpertMenu(false)
    void window.api
      .saveSettings({ conversationId: id, chatEdit: { expert, localExpert } })
      .catch((e) => editDraft(id, { error: String(e) }))
  }
  const expertOptions = <>
    {skills.length > 0 && <small>可用技能 {skills.length} · 自动匹配或输入 / 指定</small>}
    <button type="button" onClick={() => chooseExpert('')}>
      {!conv?.environment.expertEmployeeId && !conv?.environment.localExpert && <WorkspaceIcon name="check" size={16} />}{' '}
      不指定专家
    </button>
    {experts.map((a) => (
      <button key={a.id} type="button" onClick={() => chooseExpert(a.id)}>
        {conv?.environment.expertEmployeeId === a.id && (
          <WorkspaceIcon name="check" size={16} />
        )}
        {a.role}
      </button>
    ))}
    {localExperts.map(i => (
      <button key={'local-' + i.name} type="button" onClick={() => chooseExpert('', i.name)}>
        {conv?.environment.localExpert === i.name && <WorkspaceIcon name="check" size={16} />}
        {i.name} · 本机
      </button>
    ))}
    {!experts.length && !localExperts.length && <small>
      {checkingExperts ? '正在核对专家授权…'
        : state.work.error ? '暂时无法核对授权，请刷新项目'
        : project?.taskId ? '当前任务没有可用专家'
        : project ? '当前账号在此项目中没有可用专家' : '请在项目对话中选择专家'}
    </small>}
  </>
  const permissions = conv && <ApprovalPicker key={'approval:' + id} chat={conv} />
  if (prompt) return <TurnPromptPanel key={id + prompt.requestId} />

  const submit = async (queue = queueFollowUps) => {
    if (!id) return
    if (!runTarget && needsModel) {
      state.setSettingsOpen(true, 'models')
      return
    }
    if (!project && !conv?.environment.cwd) {
      editDraft(id, { error: '请先选择工作目录' })
      return
    }
    if (runTarget && !text.trim() && !files.length) {
      await window.api.stop(runTarget).catch((e) => editDraft(id, { error: String(e) }))
      return
    }
    if (!text.trim() && !files.length) return
    if (runTarget && files.length) {
      editDraft(id, { error: '请等本轮结束后再发送附件' })
      return
    }
    editDraft(id, blankDraft)
    try {
      if (runTarget && queue) await window.api.changeQueue(runTarget, { kind: 'add', text: message })
      else if (runTarget) await window.api.steer(runTarget, message)
      else await window.api.send(id, message, files)
    } catch (e) {
      const draft = useAppStore.getState().drafts[id] ?? blankDraft
      editDraft(id, {
        text: [text, draft.text].filter(Boolean).join('\n'),
        files: [...files, ...draft.files],
        quotes: [...quotes, ...(draft.quotes ?? [])],
        error: e instanceof Error ? e.message : String(e),
      })
    }
  }

  const canSend = text.trim().length > 0 || files.length > 0
  const canStop = running && !canSend
  const attach = (kind: 'file' | 'folder') => {
    const pick = kind === 'file' ? window.api.pickFile() : window.api.openDirectory()
    void pick
      .then((picked) => {
        if (typeof picked !== 'string' || !picked) return
        const current = useAppStore.getState().drafts[id] ?? blankDraft
        if (kind === 'folder') editDraft(id, { text: current.text + ' @文件夹「' + picked + '」 ' })
        else editDraft(id, { files: [...new Set([...current.files, picked])] })
      })
      .catch((e) => editDraft(id, { error: String(e) }))
  }

  return (
    <div className={cn('composer-wrap', expanded && 'expanded')}>
      {runTarget && state.queuedMessages?.length > 0 && (
        <FollowUpQueue key={runTarget.runId} target={runTarget} messages={state.queuedMessages} />
      )}
      <div className={expanded ? 'composer-shell' : undefined}>
        <div className={cn('composer', expanded && 'expanded')}>
          {query && dismissed !== text && !items.length && (
            <small className="suggest-empty" role="status">
              {query[1] === '/'
                ? skills.length
                  ? '没有匹配的技能'
                  : selectedExpert ? '这位专家没有可用技能，请检查专家关联和项目授权' : '当前对话没有可用的项目技能'
                : '没有匹配的文件或项目资料'}
            </small>
          )}
          {items.length > 0 && (
            <div className={cn('suggest-list', query?.[1] === '/' && 'skill-suggestions')}>
              {query?.[1] === '/' && <small>模型会按需选用技能，也可以手动指定多项</small>}
              {items.map((item, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={i === index}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(item)}
                >
                  {'source' in item ? <>
                    <strong>{item.name}</strong>
                    <span title={item.description}>{item.description}</span>
                    <small>{item.source}</small>
                  </> : item.name}
                </button>
              ))}
            </div>
          )}
          {error && (
            <div role="alert" className="asr-error">
              {error}
              <button type="button" aria-label="关闭错误提示" onClick={() => editDraft(id, { error: '' })}>
                <X size={14} />
              </button>
            </div>
          )}
          {quotes.length > 0 && (
            <div className="draft-quotes">
              {quotes.map((quote, i) => (
                <QuotedMessage key={i} text={quote} remove={() => editDraft(id, {
                  quotes: quotes.filter((_, index) => index !== i),
                })} />
              ))}
            </div>
          )}
          {files.length > 0 && (
            <div className="attach-row">
              {files.map((path) => (
                <button
                  key={path}
                  type="button"
                  className="attach-chip"
                  title={'移除附件 ' + path}
                  onClick={() => editDraft(id, { files: files.filter((p) => p !== path) })}
                >
                  <FileTypeIcon path={path} />
                  <span>{path.split(/[\\/]/).pop()}</span>
                  <X size={13} />
                </button>
              ))}
            </div>
          )}
          <textarea
            aria-label="对话消息"
            value={text}
            autoFocus
            placeholder={
              running
                ? `补充要求，Enter ${primary}，Tab ${alternate}`
                : expanded
                  ? '描述你的任务，@ 引用资料，/ 调用技能'
                  : '继续提问，@ 引用资料，/ 调用技能'
            }
            rows={1}
            onChange={(e) => {
              setIndex(0)
              setDismissed('')
              editDraft(id, { text: e.target.value, error: '' })
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229 || e.shiftKey) return
              if (e.key === 'Escape' && query) {
                setDismissed(text)
                return
              }
              if (items.length && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].includes(e.key)) {
                e.preventDefault()
                if (e.key === 'Enter' || e.key === 'Tab') pick(items[index] ?? items[0])
                else setIndex((index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length)
                return
              }
              if (running && canSend && e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
                e.preventDefault()
                void submit(!queueFollowUps)
                return
              }
              if (canStop) {
                if (e.key === 'Enter') e.preventDefault()
                return
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="composer-bar">
            <div className="composer-left">
              {conv && <ComposerTools key={id} chat={conv} attach={attach} running={running} experts={expertOptions}
                skills={skills.length ? skills.map(skill => {
                  const label = skillLabel(skill, skills)
                  return <button type="button" key={skill.id} title={skill.description} onClick={() => {
                    const token = '/' + (skill.local ? '本地技能' : '技能') + '「' + label + '」 '
                    editDraft(id, { text: text + (text ? ' ' : '') + token, error: '' })
                    document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
                  }}>{label}</button>
                }) : <small>{project ? '当前对话没有可用技能' : '请在项目对话中选择技能'}</small>} />}
              <div className="expert-wrap" onMouseDown={(e) => e.stopPropagation()}>
                {(project || conv?.environment.expertRole) && (
                  <button
                    type="button"
                    className="expert-chip"
                    title="选择本对话专家"
                    disabled={running}
                    aria-expanded={expertMenu}
                    onClick={toggleExperts}
                  >
                    <MaterialIcon name="badgeOutlined" size={16} />
                    <span className="expert-label">
                      {unavailable ? '请重新选择专家' : conv?.environment.localExpert || conv?.environment.expertRole?.trim() || '选择专家'}
                    </span>
                    <WorkspaceIcon name="chevronDown" size={16} />
                  </button>
                )}
                {expertMenu && (
                  <div className="attach-menu expert-menu">
                    {expertOptions}
                  </div>
                )}
              </div>
              {!expanded && permissions}
            </div>
            <div className="composer-right">
              {!expanded && (
                <span className="context-ring" title={`上下文用量估算　${tokens} / 128,000 tokens`}>
                  <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
                    <circle cx="7" cy="7" r="5.2" fill="none" stroke="#d8d8d8" strokeWidth="2.5" />
                    <circle
                      cx="7"
                      cy="7"
                      r="5.2"
                      fill="none"
                      stroke="#515151"
                      strokeWidth="2.5"
                      strokeDasharray={`${Math.min(1, tokens / 128000) * 32.67} 32.67`}
                      transform="rotate(-90 7 7)"
                    />
                  </svg>
                </span>
              )}
              {installed
                ? <InstalledModelPicker key={id + ':' + conv.environment.cwd} chatId={id} override={conv.installedModelOverride} expanded={expanded} />
                : needsModel
                ? <button type="button" className="model-btn" onClick={() => state.setSettingsOpen(true, 'models')}>配置模型</button>
                : <ModelPicker expanded={expanded} />}
              {running && canSend && (
                <>
                  <button type="button" className="follow-up-action" title={alternate + '（Tab）'}
                    onClick={() => submit(!queueFollowUps)}>
                    {queueFollowUps ? <ArrowUp size={17} /> : <ListEnd size={17} />}
                  </button>
                  <button type="button" className="follow-up-action" title="停止"
                    onClick={() => runTarget && void window.api.stop(runTarget).catch(e => editDraft(id, { error: String(e) }))}>
                    <Square size={12} fill="currentColor" />
                  </button>
                </>
              )}
              <button
                type="button"
                className={cn('send', !expanded && 'compact', (canSend || canStop) && 'ready')}
                title={canStop ? '停止' : (running ? primary : '发送') + '（Enter）'}
                disabled={!id || (!canStop && !canSend)}
                onClick={() => submit()}
              >
                {running && !canStop && queueFollowUps ? <ListEnd size={18} /> :
                  <WorkspaceIcon name={canStop ? 'stopOutline' : 'arrowUp'} size={18} />}
              </button>
            </div>
          </div>
        </div>
        {expanded && (
          <div className="composer-options">
            <GroupPicker />
            {permissions}
          </div>
        )}
      </div>
    </div>
  )
}
