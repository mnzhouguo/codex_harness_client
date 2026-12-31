import { lastMessage } from '@shared/models/message'
import { execution } from './taskExecution'
import { useEffect, useState } from 'react'
import { FileText, MessageSquare, RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { Conversation } from '@shared/models/conversation'
import type { TaskOutput } from '@shared/models/library'
import { hasUserMessage, useAppStore } from '../../stores/app_store'
import { taskError, type TaskRow } from './taskListModel'

export function useTaskChats({ project, task }: TaskRow) {
  const conversations = useAppStore(s => s.conversations)
  return conversations.filter(chat => {
    const ref = chat.environment.project
    return ref?.projectId === project.id && ref.taskId === task.id && hasUserMessage(chat)
  }).sort((a,b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

function label(chat: Conversation) {
  const first = chat.messages.find(m => m.kind === 'userText')
  const ref = chat.environment.project
  if (chat.title && chat.title !== ref?.taskTitle && chat.title !== ref?.projectTitle) return chat.title
  return first?.text.trim() || first?.paths[0]?.split(/[\\/]/).pop() || chat.title
}

function date(value: string | number) {
  return new Date(value).toLocaleString('zh-CN',{month:'numeric', day:'numeric', hour:'2-digit',minute:'2-digit'})
}

export function TaskRecords({ chats, results, discuss }: { chats: Conversation[]; results: boolean; discuss?: (text: string) => void }) {
  const navigate = useNavigate()
  const states = useAppStore(s => s.runStates)
  const [files, show] = useState<TaskOutput[]>()
  const [error, fail] = useState('')
  const [loading, load] = useState(false)
  const [version, refresh] = useState(0)
  const ids = new Map(chats.map(chat => [chat.id, chat]))
  const outputs = files?.filter(file => ids.has(file.conversation))
  const answers = results ? chats.flatMap(chat => {
    const reply = lastMessage(chat.messages, m => m.kind === 'assistantText' && !m.running && m.text.trim() &&
      (!m.phase || m.phase === 'final_answer'))
    return reply ? [{chat,reply}] : []
  }) : []

  useEffect(() => {
    if (!results || !chats.length) return
    let current = true
    fail('')
    show(undefined)
    window.api.libraryOutputs().then(items => { if (current) show(items) })
      .catch(err => { if (current) fail(taskError(err)) })
    return () => { current = false }
  }, [results, version, chats.length])

  async function open(id: string, file?: TaskOutput) {
    if (loading || !ids.has(id)) return
    load(true)
    fail('')
    try {
      const state = await window.api.selectConversation(id)
      const { hydrate, setDeliveryTab } = useAppStore.getState()
      if (file) {
        const snap = await window.api.openFile(id, file.path)
        hydrate(snap)
        if (snap.deliveryError) throw Error(snap.deliveryError)
        setDeliveryTab('交付成果')
        navigate('/', {state:{deliveryId:id}})
      } else {
        hydrate(state)
        navigate('/')
      }
    } catch (err) { fail(taskError(err)) }
    finally { load(false) }
  }

  if (!chats.length) return <p className="task-record-empty">{results ? '暂无对话结果' : '还没有与此任务关联的对话'}</p>
  return <div className="task-records">
    {error && <p role="alert">{error}</p>}
    {!results ? <>
      <small>点击记录继续本机当前账号的任务对话</small>
      {chats.map(chat => <button key={chat.id} disabled={loading} onClick={() => open(chat.id)}>
        <MessageSquare size={15}/><span>{label(chat)}
          <small>{execution(chat,states[chat.id])?.label} · {date(chat.updatedAt)} · {chat.messages.filter(m => m.kind === 'userText').length} 轮{chat.archived && ' · 已归档'}</small>
        </span>
      </button>)}
    </> : <>
      <header>交付文件 {outputs?.length}
        <button aria-label="刷新交付文件" disabled={loading} onClick={() => refresh(v => v+1)}><RefreshCw size={14}/></button></header>
      {outputs?.map(file => <button key={JSON.stringify([file.conversation,file.path])} title={file.path}
        disabled={loading} onClick={() => open(file.conversation,file)}>
        <FileText size={16}/><span>{file.name}<small>{date(file.updatedAt)} · {label(ids.get(file.conversation)!)}</small></span>
      </button>)}
      {!outputs?.length && !error && <small>{outputs ? '暂无可打开的交付文件' : '正在核对本地文件…'}</small>}
      <header>各次对话的最新回复 {answers.length}</header>
      {answers.map(({chat,reply}) => <div className="task-answer-row" key={chat.id}><button disabled={loading} onClick={() => open(chat.id)}>
        <span><strong>{label(chat)}</strong><span className="task-answer">{reply.text}</span>
          <small>{date(reply.createdAt)} · 查看完整对话</small></span>
      </button>
        {discuss && <button className="task-share" onClick={() => discuss(reply.text)}>引用回复到讨论</button>}
      </div>)}
      {!answers.length && <small>暂无已完成的回复</small>}
    </>}
  </div>
}
