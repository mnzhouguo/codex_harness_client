import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, RefreshCw, Reply, X } from 'lucide-react'
import type { Project } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { referenceChoices, ReferenceText, useRoomMembers } from './RoomReferences'
import { mergeMessages, refreshRoom, request, useRoomUpdates, useScope, type History, type Message, type RoomRef } from './room'
import { taskError } from './taskListModel'

type Topic = {kind:'task' | 'plan'; id:string; title:string}
type Props = {
  topic: Topic
  project: Project
  person: (id:string) => string
  quote?: string
  consume?: () => void
}

export function discussionMessages(messages: Message[], topic: Topic) {
  const related = new Set<number>()
  return messages.filter(m => {
    if (m.refs?.some(r => r.kind === topic.kind && r.id === topic.id) || (m.reply && related.has(m.reply))) {
      related.add(m.id)
      return !m.recalled
    }
    return false
  }).reverse()
}

export function TeamDiscussion({ project, topic, person, quote, consume }: Props) {
  const scope = useScope()
  const { me, error:offline, roomProtocol, people } = useAppStore(s => s.work)
  const key = JSON.stringify(['discussion',scope,project.id,topic.kind,topic.id])
  const [messages, setMessages] = useState<Message[]>([])
  const [older, more] = useState(false)
  const [ready, loaded] = useState(false)
  const [reading, read] = useState(false)
  const [busy, saving] = useState(false)
  const [error, fail] = useState('')
  const [readError, failed] = useState('')
  const text = useRef<HTMLTextAreaElement>(null)
  const nonce = useRef({data:'',id:''})
  const cursor = useRef(0)
  const first = useRef<number | undefined>(undefined)
  const [draft] = useState(() => {
    try {
      const value = JSON.parse(sessionStorage.getItem(key) ?? 'null')
      if (typeof value?.body === 'string') return value as {body:string; mention:string; file:string; reply?:number}
    } catch { /* 存储不可用 */ }
    return {body:'',mention:'',file:'',reply:undefined}
  })
  const [reply, respond] = useState(draft.reply)
  const [mention, remind] = useState(draft.mention)
  const [file, attach] = useState(draft.file)
  const [body, write] = useState(() => [draft.body,quote].filter(Boolean).join('\n\n'))
  const saved = JSON.stringify({body,mention,file,reply})
  const available = (roomProtocol ?? 0) >= 2
  const writable = available && !offline && project.phase !== 'archived' && !!me
  const {members,mentions} = useRoomMembers(project,person,people)
  const choices = members.filter(id => id !== me && !people?.some(p => p.id === id && p.disabled))
  const assets = useMemo(() => referenceChoices(project,'file',person),[project.assets])
  const shown = discussionMessages(messages,topic)
  const history = (params: object) => request<History>(scope,project.id,'history',params)

  useEffect(() => {
    if (quote) { consume?.(); text.current?.focus() }
  }, [])
  useEffect(() => {
    try {
      if (body || mention || file || reply) sessionStorage.setItem(key,saved)
      else sessionStorage.removeItem(key)
    } catch { /* 存储不足时仍允许发送 */ }
  }, [key,saved])
  useRoomUpdates(key, async active => {
    if (!available) return
    try {
      const after = cursor.current
      let result = await history(after ? {after} : {exact:true})
      if (!active()) return
      const reset = !after || first.current !== result.firstId
      if (after && reset) result = await history({exact:true})
      if (!active()) return
      first.current = result.firstId
      cursor.current = result.cursor
      if (reset) more(!!result.items.length && result.items[0].id > (result.firstId ?? 0))
      setMessages(old => mergeMessages(reset ? [] : old,result.items))
      if (!reset && result.more && result.cursor > after) refreshRoom()
      failed('')
    } catch (e) {
      if (active()) failed(taskError(e))
    } finally {
      if (active()) loaded(true)
    }
  })
  async function previous() {
    read(true)
    const before = messages[0]?.id
    try {
      const result = await history({before})
      if (first.current !== result.firstId) { refreshRoom(); return }
      setMessages(old => mergeMessages(old,result.items))
      const start = result.items[0]?.id
      more(!!start && start < before && start > (result.firstId ?? 0))
      failed('')
    } catch (e) { failed(taskError(e)) }
    finally { read(false) }
  }
  async function send(e: FormEvent) {
    e.preventDefault()
    if (!writable || busy || !body.trim()) return
    const asset = assets.find(a => a.id === file)
    if (file && !asset) return fail('引用的项目文档已不可用，请重新选择。')
    if (mention && !choices.includes(mention)) return fail('提醒的成员已不可用，请重新选择。')
    if (reply && !shown.some(m => m.id === reply)) return fail('原消息已不可用，请取消回复。')
    let value = ''
    const refs: RoomRef[] = []
    function add(kind: RoomRef['kind'], id: string, name: string) {
      refs.push({kind,id,start:value.length,end:value.length + name.length})
      value += name + ' '
    }
    add(topic.kind,topic.id,topic.title)
    if (mention) add('member',mention,'@' + mentions.get(mention))
    if (asset) add('file',asset.id,asset.name)
    value = value.trimEnd() + '\n' + body.trim()
    if (value.length > 6000) return fail('包含引用后超过 6000 字，请精简内容。')
    const data = {body:value,refs,mentions:mention ? [mention] : [],reply}
    const encoded = JSON.stringify(data)
    if (nonce.current.data !== encoded) nonce.current = {data:encoded,id:crypto.randomUUID()}
    saving(true)
    fail('')
    try {
      await request(scope,project.id,'send',{...data,nonce:nonce.current.id})
      nonce.current.data = ''
      write('')
      try { if (sessionStorage.getItem(key) === saved) sessionStorage.removeItem(key) } catch { /* 窗口存储不可用 */ }
      respond(undefined)
      remind('')
      attach('')
      refreshRoom()
    } catch (err) { fail(taskError(err)) }
    finally { saving(false) }
  }

  if (!available) return <p className="task-record-empty">当前项目服务不支持关联讨论。</p>
  return <div className="work-thread">
    <header>项目群中的相关讨论
      <button aria-label="刷新讨论" onClick={refreshRoom}><RefreshCw size={14}/></button>
    </header>
    <div className="work-thread-messages">
      {readError && <p role="alert">{readError}</p>}
      {!shown.length && !readError && <small>{!ready ? '正在加载…' : older ? '近期消息中没有相关讨论。' : '暂无相关讨论。'}</small>}
      {shown.map(m => <article key={m.id}>
        <header><strong>{mentions.get(m.sender) ?? person(m.sender)}</strong><small>{new Date(m.created).toLocaleString('zh-CN')}</small>
          {writable && <button title="回复" onClick={() => { respond(m.id); text.current?.focus() }}><Reply size={14}/></button>}
          <Link title="在项目群中查看" to={'/projects/' + encodeURIComponent(project.id) + '?room=' + m.id}><ArrowUpRight size={15}/></Link>
        </header>
        <p><ReferenceText body={m.body} refs={m.refs}/>{m.filename && ' · ' + m.filename}</p>
      </article>)}
      {older && <button className="task-link" disabled={reading} onClick={previous}>{reading ? '正在加载…' : '查找更早的讨论'}</button>}
    </div>
    {writable && <form onSubmit={send}>
      <fieldset disabled={busy}>
        {reply && <button type="button" onClick={() => respond(undefined)}>取消回复 · {person(shown.find(m => m.id === reply)?.sender ?? '')}<X size={13}/></button>}
        <small>发送后所有项目成员可见</small>
        <textarea ref={text} aria-label="讨论内容" rows={3} value={body} placeholder="参与讨论，Ctrl + Enter 发送"
          onChange={e => write(e.target.value)} onKeyDown={e => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}/>
        <div>
          <select aria-label="提醒成员" value={mention} onChange={e => remind(e.target.value)}>
            <option value="">@ 成员</option>
            {choices.map(id => <option key={id} value={id}>{mentions.get(id)}</option>)}
          </select>
          {!!assets.length && <select aria-label="引用项目文档" value={file} onChange={e => attach(e.target.value)}>
            <option value="">引用文档</option>
            {assets.map(a => <option key={a.id} value={a.id}>{a.name} · {a.detail}</option>)}
          </select>}
          <button className="project-btn primary" disabled={!body.trim()}>{busy ? '发送中…' : '发送到项目群'}</button>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>}
  </div>
}
