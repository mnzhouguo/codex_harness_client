import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AtSign,
  Bell,
  BellOff,
  Copy,
  Download,
  FileText,
  Paperclip,
  Reply,
  Search,
  Smile,
  Undo2,
  User,
  Users,
  CircleCheck,
  ChevronRight,
  History as HistoryIcon,
  Video,
  Zap,
  Image as ImageIcon,
  X,
} from 'lucide-react'
import type { Project } from '@shared/models/project'
import { useAppStore } from '../../stores/app_store'
import { AppDialog } from '../AppDialog'
import {
  draftKey,
  mergeMessages,
  recent,
  refreshRoom,
  request,
  useInbox,
  useScope,
  useRoomUpdates,
  type History,
  type Inbox,
  type Message,
  type Outgoing,
  type RoomRef,
} from './room'
import {
  adjustRefs, loadDraft, outgoingText, ReferenceDialog, ReferenceText, ReferenceTools, shiftRefs,
  type Choice, type Resource,
} from './RoomReferences'
import './room.css'

type Props = {
  project: Project
  person: (id: string) => string
  inbox?: Inbox
  target: number
  hidden: boolean
  onOpen: (ref: RoomRef) => void
}
const disconnected = '暂时无法连接团队服务，请检查网络后重试'
function reason(e: unknown) {
  const message = (e instanceof Error ? e.message : String(e)).replace(/^.*Error: /, '')
  return /fetch failed|failed to fetch|network|timeout|timed out/i.test(message) ? disconnected : message
}
const clock = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
}).format
const shortTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format
const messageDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long' }).format
const size = (bytes: number) => (bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB')
const empty: Outgoing[] = []
function encode(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(Error('无法读取文件'))
    reader.readAsDataURL(file)
  })
}

export function ProjectRoom({ project, person, inbox, target, hidden, onOpen }: Props) {
  const scope = useScope()
  const key = draftKey(scope, project.id)
  const { people, me, roomConnected, roomSignal, roomProtocol } = useAppStore((s) => s.work)
  const tick = useInbox((s) => s.tick)
  const pending = useInbox((s) => s.pending[key] ?? empty)
  const members = [
    ...new Set(
      [project.owner, ...(project.members ?? []), project.developer, project.tester].filter(
        (id): id is string => !!id,
      ),
    ),
  ]
  const mentions = useMemo(() => {
    const names = new Map(people?.map(p => [p.id, p.name]))
    const counts = new Map<string, number>()
    for (const id of members) counts.set(person(id), (counts.get(person(id)) ?? 0) + 1)
    return new Map(members.map(id => {
      const label = person(id)
      return [id, counts.get(label) === 1 ? label : label + '（' + (names.get(id) || id) + '）']
    }))
  }, [people, project.members, project.owner, project.developer, project.tester])
  const mentionName = (id: string) => mentions.get(id) ?? person(id)
  const api = <T,>(op: string, data: object = {}) => request<T>(scope, project.id, op, data)
  const [items, setItems] = useState<Message[]>([])
  const [{ body: draft, refs }, setDraft] = useState(() => loadDraft(localStorage.getItem(key) || ''))
  const backdrop = useRef<HTMLDivElement>(null)
  const [file, attach] = useState<File>()
  const [reply, quote] = useState<Message>()
  const [panel, open] = useState('')
  const [search, find] = useState('')
  const [results, show] = useState<Message[]>()
  const [moreResults, setMoreResults] = useState(false)
  const searchVersion = useRef(0)
  async function searchHistory(before?: number) {
    const version = ++searchVersion.current
    try {
      const h = await api<History>('history', { search, before })
      if (version !== searchVersion.current) return
      show((old) => (before ? [...(old ?? []), ...h.items] : h.items))
      setMoreResults(h.more)
    } catch (e) {
      reject(e)
    }
  }
  const [error, fail] = useState('')
  const [notice, inform] = useState('')
  const openingMeeting = useRef(false)
  const [quick, showQuick] = useState(false)
  async function meeting(invite: number | string) {
    if (openingMeeting.current) return
    openingMeeting.current = true
    let popup: Window | null = null
    try {
      showQuick(false)
      if (window.api.browser) {
        popup = window.open('about:blank', '_blank')
        if (!popup) throw Error('请允许打开会议窗口')
        popup.opener = null
      }
      const url = await window.api.openMeeting(scope, project.id, invite)
      if (url && popup) popup.location.replace(url)
    } catch (e) {
      popup?.close()
      reject(e)
    } finally {
      openingMeeting.current = false
      refreshRoom()
    }
  }
  const [preview, view] = useState<{ src: string; id: number }>()
  const [muted, mute] = useState(false)
  const [ready, loaded] = useState(false)
  const [more, older] = useState(false)
  const [later, newer] = useState(false)
  const [newCount, count] = useState(0)
  const [busy, lock] = useState(false)
  const [start, jump] = useState({ id: Number.isSafeInteger(target) && target > 0 ? target : 0 })
  const list = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const [filter, setFilter] = useState<string>()
  const [board, setBoard] = useState(false)
  const tasks = project.tasks?.filter((t) => t.status !== 'cancelled') ?? []
  const plans = project.plans ?? []
  const picker = useRef<HTMLInputElement>(null)
  const cursor = useRef(0)
  const seen = useRef(0)
  const firstId = useRef<number | undefined>(undefined)
  const scroll = useRef<number | string>('bottom')
  const pinned = useRef(true)
  const generation = useRef(0)
  const archived = project.phase === 'archived'
  const write = (value: string, next: RoomRef[] = []) => {
    const data = { body: value, refs: next }
    setDraft(data)
    try {
      if (value) localStorage.setItem(key, next.length ? 'room-v2:' + JSON.stringify(data) : value)
      else localStorage.removeItem(key)
    } catch {
      fail('本机草稿保存失败，请检查可用空间')
    }
  }
  function reject(e: unknown) {
    const message = reason(e)
    fail(message)
    if (message.includes('消息不存在或无权查看') && start.id > 0) {
      jump({ id: -1 })
      inform('原消息不存在或无权查看')
    }
    if (message.includes('失去项目访问权限')) {
      recent.delete(key)
      localStorage.removeItem(key)
      setItems([])
      view(undefined)
      show(undefined)
      void window.api.workList()
    }
  }
  useEffect(() => {
    cursor.current = 0
    loaded(false)
    setItems([])
    count(0)
    fail('')
    older(false)
    newer(false)
    generation.current++
  }, [start])
  useRoomUpdates(start, async (active) => {
    try {
      const initial = !cursor.current
      const cached = initial && !start.id && !inbox?.unread ? recent.get(key) : undefined
      const after = cursor.current || cached?.cursor
      const result = await api<History>(
        'history',
        after ? { after } : { unread: start.id === 0, around: start.id > 0 ? start.id : undefined, exact: true },
      )
      if (!active()) return
      if (!initial && firstId.current !== result.firstId) {
        recent.delete(key)
        seen.current = 0
        show(undefined)
        view(undefined)
        quote(undefined)
        jump({ id: 0 })
        return
      }
      fail((previous) => (previous === disconnected ? '' : previous))
      firstId.current = result.firstId
      if (cached && (cached.firstId !== result.firstId || result.more)) {
        recent.delete(key)
        refreshRoom()
        return
      }
      seen.current = Math.max(seen.current, result.seen)
      mute(result.muted)
      const rows = mergeMessages(cached?.items ?? [], result.items)
      if (rows.some((m) => m.recalled))
        show((old) => old?.filter((row) => !rows.some((m) => m.id === row.id && m.recalled)))
      if (initial) {
        scroll.current = result.from ? 'top' : 'bottom'
        older(!!rows.length && (result.firstId ?? 0) < rows[0].id)
        newer(!!result.from && result.more)
        setItems(rows)
        loaded(true)
      } else if (rows.length) {
        if (!hidden && pinned.current && !later) scroll.current = 'bottom'
        else count((n) => n + rows.filter((m) => !m.recalled).length)
        setItems((old) =>
          mergeMessages(
            old,
            rows.filter((m) => (!later && !m.recalled) || old.some((o) => o.id === m.id)),
          ),
        )
      }
      cursor.current = result.cursor
      if (after && result.more) refreshRoom()
    } catch (e) {
      if (active()) reject(e)
    }
  })
  useLayoutEffect(() => {
    const el = list.current
    if (!el || !ready) return
    if (scroll.current === 'bottom') el.scrollTop = el.scrollHeight
    if (scroll.current === 'top') el.scrollTop = 0
    if (typeof scroll.current === 'number') el.scrollTop += el.scrollHeight - scroll.current
    scroll.current = ''
    if (!later && items.length && cursor.current)
      recent.set(key, {
        items: items.slice(-100),
        cursor: cursor.current,
        seen: seen.current,
        firstId: firstId.current,
        more,
        muted,
      })
    if (preview && items.some((m) => m.id === preview.id && m.recalled)) view(undefined)
    if (reply && items.some((m) => m.id === reply.id && m.recalled)) quote(undefined)
  }, [items, ready, later, pending])
  useEffect(() => {
    const el = list.current
    if (!el || !ready || hidden) return
    let timer: number
    function check() {
      if (!el) return
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 36
      if (pinned.current) count(0)
      clearTimeout(timer)
      if (!document.hasFocus() || document.hidden || preview || panel) return
      timer = window.setTimeout(() => {
        if (!document.hasFocus() || document.hidden || document.querySelector('.dialog-mask')) return
        const box = el.getBoundingClientRect()
        const visible = Array.from(el.querySelectorAll<HTMLElement>('[data-id]'))
          .reverse()
          .find((row) => {
            const rect = row.getBoundingClientRect()
            return (
              rect.bottom > box.top &&
              rect.top < box.bottom &&
              (rect.bottom <= box.bottom + 1 || rect.height > box.height)
            )
          })
        const id = Number(visible?.dataset.id)
        if (id > seen.current) {
          const old = seen.current
          seen.current = id
          void api('read', { id })
            .then(refreshRoom)
            .catch(() => {
              if (seen.current === id) seen.current = old
            })
        }
      }, 350)
    }
    check()
    el.addEventListener('scroll', check)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('scroll', check)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [items, ready, panel, preview, tick, roomSignal, hidden])
  async function page(forward: boolean) {
    const version = generation.current
    lock(true)
    try {
      const h = await api<History>(
        'history',
        forward ? { around: items[items.length - 1].id + 1 } : { before: items[0].id },
      )
      if (version !== generation.current) return
      if (forward) {
        newer(h.more)
        if (!h.more) cursor.current = h.cursor
      } else {
        older(h.more)
        scroll.current = list.current!.scrollHeight
      }
      setItems((old) => mergeMessages(old, h.items))
    } catch (e) {
      reject(e)
    } finally {
      lock(false)
    }
  }
  function locate(id: number) {
    open('')
    const row = list.current?.querySelector<HTMLElement>('[data-id="' + id + '"]')
    if (row) {
      row.scrollIntoView({ block: 'center' })
      row.animate([{ background: '#fff0ba' }, { background: 'transparent' }], { duration: 1400 })
    } else jump({ id })
  }
  function queue(msg: Outgoing, remove = false) {
    useInbox.setState((s) => {
      const rows = (s.pending[key] ?? []).filter((m) => m.nonce !== msg.nonce)
      return { pending: { ...s.pending, [key]: remove ? rows : [...rows, msg] } }
    })
  }
  async function send(msg: Outgoing) {
    queue(msg)
    try {
      await api('send', msg)
      queue(msg, true)
      if (later) jump({ id: -1 })
      scroll.current = 'bottom'
      refreshRoom()
    } catch (e) {
      if (useInbox.getState().pending[key]?.some((m) => m.nonce === msg.nonce)) queue({ ...msg, error: reason(e) })
    }
  }
  async function submit() {
    if (archived || busy || (!draft.trim() && !file)) return
    lock(true)
    try {
      const msg: Outgoing = {
        nonce: crypto.randomUUID(),
        ...outgoingText(draft, refs, mentions, me),
        reply: reply?.id,
      }
      if (file) msg.file = { name: file.name, data: await encode(file) }
      write('')
      attach(undefined)
      quote(undefined)
      open('')
      fail('')
      scroll.current = 'bottom'
      void send(msg)
    } catch (e) {
      reject(e)
    } finally {
      lock(false)
    }
  }
  function choose(f?: File) {
    if (!f) return
    if (!f.size || f.size > 8388608 || f.name.length > 180)
      return fail('请选择非空且不超过 8 MB、文件名不超过 180 字的附件')
    fail('')
    attach(f)
  }
  useLayoutEffect(() => {
    const layer = backdrop.current
    const el = editor.current
    if (!layer || !el) return
    const align = () => {
      layer.style.width = el.clientWidth + 'px'
      layer.scrollTop = el.scrollTop
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(el)
    return () => observer.disconnect()
  }, [!!refs.length, hidden])
  const menu = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [index, highlight] = useState(0)
  const [selection, select] = useState<{ kind: Resource; from: number; to: number }>()
  const term = query.toLowerCase()
  const matches = panel === 'mention' ? [...mentions].filter(([id, name]) =>
    id !== me && name.toLowerCase().includes(term)) : []
  if (panel === 'mention' && (roomProtocol ?? 0) >= 3 && members.some(id => id !== me) &&
      ('所有人'.includes(term) || 'all'.startsWith(term))) matches.unshift(['all', '所有人'])
  const active = index < matches.length ? index : 0

  function suggest(el: HTMLTextAreaElement) {
    const prefix = el.value.slice(0, el.selectionStart)
    const token = /@([^@\s]*)$/.exec(prefix)
    if (!token || el.selectionStart !== el.selectionEnd) return open('')
    setQuery(token[1])
    highlight(0)
    open('mention')
  }

  useLayoutEffect(() => {
    const el = editor.current
    const list = menu.current
    if (!el || !list) return
    // 用相同宽度和排版测量 @ 的位置，包含自动折行及输入框内部滚动。
    const place = () => {
      const mirror = document.createElement('div')
      mirror.className = 'room-measure'
      mirror.style.width = el.clientWidth + 'px'
      mirror.textContent = el.value.slice(0, el.selectionStart - query.length - 1)
      const marker = document.createElement('span')
      marker.textContent = '@'
      mirror.append(marker)
      el.after(mirror)
      const x = el.parentElement!.offsetLeft + marker.offsetLeft
      const y = el.parentElement!.offsetTop + marker.offsetTop - el.scrollTop
      const line = parseFloat(getComputedStyle(el).lineHeight)
      mirror.remove()
      const below = list.parentElement!.clientHeight - y - line - 4
      list.style.left = Math.max(0, Math.min(x, list.parentElement!.clientWidth - list.offsetWidth)) + 'px'
      list.style.top = (below >= list.offsetHeight ? y + line + 4 : y - list.offsetHeight - 4) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    observer.observe(list)
    el.addEventListener('scroll', place)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', place)
    }
  }, [panel, draft, query])
  useLayoutEffect(() => {
    menu.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active, query, panel])

  function replace(from: number, to: number, content: string | Choice[]) {
    const el = editor.current!
    const added: RoomRef[] = []
    let text = ''
    if (typeof content === 'string') text = content
    else for (const item of content) {
      const start = from + text.length
      text += (item.kind === 'member' || item.kind === 'all' ? '@' : '') + item.name
      added.push({ kind: item.kind, id: item.id, start, end: from + text.length })
      text += ' '
    }
    const value = draft.slice(0, from) + text + draft.slice(to)
    if (value.length > el.maxLength) return fail('消息不能超过 6000 个字符')
    const caret = from + text.length
    const next = shiftRefs(refs, from, to, caret - to)
    if (next.length + added.length > 100) return fail('一条消息最多引用 100 项')
    write(value, [...next, ...added].sort((a, b) => a.start - b.start))
    open('')
    select(undefined)
    requestAnimationFrame(() => {
      if (!el.isConnected) return
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  }
  function mention(id: string) {
    const el = editor.current!
    const prefix = draft.slice(0, el.selectionStart)
    const from = panel === 'mention' ? prefix.lastIndexOf('@') : prefix.replace(/@$/, '').length
    const choice: Choice = id === 'all' ? { kind: 'all', id, name: '所有人' }
      : { kind: 'member', id, name: mentionName(id) }
    replace(Math.max(0, from), el.selectionEnd, [choice])
  }
  async function download(m: Message, image = false) {
    try {
      if (image) {
        const { data } = await api<{ data: string }>('file', { id: m.id })
        view({
          id: m.id,
          src:
            'data:image/' + m.filename!.split('.').pop()!.toLowerCase().replace('jpg', 'jpeg') + ';base64,' + data,
        })
      } else {
        const { path } = await api<{ path: string }>('download', { id: m.id })
        inform('已保存到 ' + path)
      }
    } catch (e) {
      reject(e)
    }
  }
  const messages = useMemo(() => {
    const byId = new Map(items.map((row) => [row.id, row]))
    let previousDate = messageDate(Date.now())
    return items.map((m) => {
      const date = messageDate(m.created)
      const showDate = date !== previousDate
      previousDate = date
      const own = m.sender === me
      const original = m.reply && byId.get(m.reply)
      const subject = !archived && roomProtocol && roomProtocol >= 4 && /^【视频会议】(.{1,100})$/u.exec(m.body)?.[1]
      return (
        <div key={m.id} data-id={m.id}>
          {showDate && <time className="room-divider">{date}</time>}
          {m.recalled ? (
            <div className="room-divider">{own ? '你' : person(m.sender)}撤回了一条消息</div>
          ) : (
            <div className={'room-row' + (own ? ' own' : '')}>
              <div className="room-content">
                <small className="room-meta">
                  {!own && person(m.sender)}
                  <time>{shortTime(m.created)}</time>
                </small>
                <div className="room-bubble" title={clock(m.created)}>
                  {!!m.reply && (
                    <button className="room-quote" onClick={() => locate(m.reply!)}>
                      {original
                        ? original.recalled
                          ? '原消息已撤回'
                          : person(original.sender) + '：' + (original.body || original.filename)?.slice(0, 70)
                        : '查看原消息'}
                    </button>
                  )}
                  {subject ? (
                    <button className="room-meeting-card" onClick={() => void meeting(m.id)}>
                      <Video size={21} />
                      <span><strong>{subject}</strong><small>加入视频会议 · 会后查看纪要</small></span>
                      <ChevronRight size={16} />
                    </button>
                  ) : <ReferenceText body={m.body} refs={m.refs} onOpen={onOpen} />}
                  {m.filename && (
                    <div className="room-file">
                      <button onClick={() => void download(m, /\.(png|jpe?g|webp|gif)$/i.test(m.filename!))}>
                        <FileText size={20} />
                        {m.filename} · {size(m.bytes!)}
                      </button>
                      <button title="下载附件" onClick={() => void download(m)}>
                        <Download size={16} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
              {own && (
                <span className="room-sent" title="已发送">
                  <CircleCheck size={14} />
                </span>
              )}
              <div className="room-actions">
                {!archived && (
                  <button
                    title="引用回复"
                    onClick={() => {
                      quote(m)
                      editor.current?.focus()
                    }}
                  >
                    <Reply size={15} />
                  </button>
                )}
                {!!m.body && (
                  <button title="复制" onClick={() => void navigator.clipboard.writeText(m.body).catch(reject)}>
                    <Copy size={15} />
                  </button>
                )}
                {own && Date.now() - m.created <= 120000 && (
                  <button
                    title="撤回"
                    onClick={() => void api('recall', { id: m.id }).then(refreshRoom).catch(reject)}
                  >
                    <Undo2 size={15} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )
    })
  }, [items, me, people, archived, start, key, onOpen, roomProtocol])
  const toggle = (name: string) => open(panel === name ? '' : name)
  const historyButton = (
    <button title="聊天记录" aria-pressed={panel === 'search'} onClick={() => toggle('search')}>
      <HistoryIcon size={18} />
    </button>
  )
  if (!roomProtocol) return <div className="project-error">团队服务尚未开启沟通功能，请刷新项目或升级服务端。</div>
  return (
    <div
      className="room"
      hidden={hidden}
      data-room={hidden ? undefined : project.id}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        choose(e.dataTransfer.files[0])
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          open('')
          view(undefined)
        }
      }}
    >
      {quick && <AppDialog title="快速会议" onClose={() => showQuick(false)}>
        <form className="ui-form" onSubmit={e => {
          e.preventDefault()
          const title = String(new FormData(e.currentTarget).get('title') ?? '').trim()
          if (title) void meeting(title)
        }}>
          <p className="ui-message">发起后将在本群发送会议邀请。入会时麦克风和摄像头默认关闭。</p>
          <input name="title" aria-label="快速会议" required maxLength={100}
            defaultValue={project.title + ' · 项目会议'} onFocus={e => e.target.select()}/>
          <footer>
            <button type="button" onClick={() => showQuick(false)}>取消</button>
            <button type="submit" className="ink-btn">发起会议</button>
          </footer>
        </form>
      </AppDialog>}
      <div className="room-main">
        {!roomConnected && <div className="room-note">正在重连…</div>}
        {panel === 'search' && (
          <div className="room-panel">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (search.trim()) void searchHistory()
              }}
            >
              <input
                autoFocus
                placeholder="搜索消息或文件名"
                maxLength={100}
                value={search}
                onChange={(e) => {
                  searchVersion.current++
                  find(e.target.value)
                  show(undefined)
                  setMoreResults(false)
                }}
              />
              <button>搜索</button>
              <button type="button" onClick={() => open('')}>
                <X size={15} />
              </button>
            </form>
            {results?.length === 0 && <small>未找到相关消息</small>}
            {results?.map((m) => (
              <button key={m.id} onClick={() => locate(m.id)}>
                {person(m.sender)} · {clock(m.created)}　{(m.body || m.filename)?.slice(0, 80)}
              </button>
            ))}
            {moreResults && results?.length ? (
              <button onClick={() => void searchHistory(results[results.length - 1].id)}>更多搜索结果</button>
            ) : null}
          </div>
        )}
        {(error || notice) && (
          <div className="room-note" role="status">
            {error || notice}
            {error && (
              <button
                onClick={() => {
                  fail('')
                  refreshRoom()
                }}
              >
                重试
              </button>
            )}
            <button
              onClick={() => {
                fail('')
                inform('')
              }}
            >
              <X size={15} />
            </button>
          </div>
        )}
        <div className="room-stream">
          <div className="room-log" ref={list} role="log" aria-label="项目消息">
            {more && (
              <button className="room-more" disabled={busy} onClick={() => void page(false)}>
                加载更早的消息
              </button>
            )}
            {!items.length && !pending.length && (
              <div className="room-empty">
                {!ready
                  ? error
                    ? ''
                    : '正在加载…'
                  : start.id > 0
                    ? '原消息不可见'
                    : '还没有消息，和项目成员打个招呼吧'}
              </div>
            )}
            {messages}
            {pending.map((m) => (
              <div className="room-pending" key={m.nonce}>
                {m.body} {m.file?.name}
                {m.error ? (
                  <>
                    <span>{m.error}</span>
                    <button onClick={() => void send({ ...m, error: undefined })}>重新发送</button>
                    <button onClick={() => queue(m, true)}>删除</button>
                  </>
                ) : (
                  <small>发送中…</small>
                )}
              </div>
            ))}
            {later && (
              <button className="room-more" disabled={busy} onClick={() => void page(true)}>
                加载后续消息
              </button>
            )}
          </div>
          {(newCount > 0 || later || start.id > 0) && (
            <button className="room-jump" onClick={() => jump({ id: -1 })}>
              {newCount ? newCount + ' 条新消息' : '回到最新消息'} ↓
            </button>
          )}
        </div>
        {archived ? (
          <div className="room-tools">项目已归档，仅可查看历史记录 {historyButton}</div>
        ) : (
          <div className="room-compose">
            {panel === 'emoji' && (
              <div className="room-panel">
                {Array.from('😀😄😂😊😍🤔😅😭😎👍👏🙏💪🤝🎉❤️✅🚀')
                  .filter((v) => v !== '️')
                  .map((v) => (
                    <button key={v} onClick={() => replace(editor.current!.selectionStart, editor.current!.selectionEnd, v)}>
                      {v}
                    </button>
                  ))}
              </div>
            )}
            {panel === 'mention' && (
              <div ref={menu} className="room-candidates" onMouseDown={e => e.preventDefault()}>
                <div role="listbox" id="room-members" aria-label="选择提及成员">
                  {matches.map(([id, name], i) => (
                    <button key={id} type="button" role="option" id={'room-option-' + i} tabIndex={-1}
                      aria-label={id === 'all' ? '所有人 All' : undefined}
                      aria-selected={i === active} title={name} onMouseMove={() => highlight(i)}
                      onClick={() => mention(id)}>
                      <b aria-hidden="true">{id === 'all' ? <Users size={16} /> : Array.from(name)[0]}</b>
                      <span>{name}</span>
                      {id === 'all' && <small>All</small>}
                      {id === project.owner && <small>群主</small>}
                    </button>
                  ))}
                  {!matches.length && <small>{term ? '未找到匹配的成员' : '暂无其他成员'}</small>}
                </div>
              </div>
            )}
            <div className="room-tools">
              <button title="表情" onClick={() => toggle('emoji')}>
                <Smile size={19} />
              </button>
              <button
                title="发送图片"
                onClick={() => {
                  if (picker.current) {
                    picker.current.accept = 'image/*'
                    picker.current.click()
                  }
                }}
              >
                <ImageIcon size={18} />
              </button>
              <button
                title="发送图片或文件"
                onClick={() => {
                  if (picker.current) {
                    picker.current.accept = ''
                    picker.current.click()
                  }
                }}
              >
                <Paperclip size={19} />
              </button>
              <input
                hidden
                type="file"
                ref={picker}
                onChange={(e) => {
                  choose(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              <button title="提及成员" disabled={busy} onMouseDown={e => e.preventDefault()} onClick={() => {
                const el = editor.current!
                el.focus()
                if (panel === 'mention') return open('')
                if (!el.value.slice(0, el.selectionStart).endsWith('@')) {
                  if (el.value.length >= el.maxLength && el.selectionStart === el.selectionEnd) return
                  el.setRangeText('@', el.selectionStart, el.selectionEnd, 'end')
                  write(el.value, adjustRefs(draft, el.value, el.selectionStart, refs))
                }
                suggest(el)
              }}>
                <AtSign size={19} />
              </button>
              {historyButton}
              {roomProtocol >= 2 && <ReferenceTools disabled={busy} choose={kind => {
                const el = editor.current!
                open('')
                select({ kind, from: el.selectionStart, to: el.selectionEnd })
              }} />}
              {selection && <ReferenceDialog kind={selection.kind} project={project} person={person}
                limit={100 - refs.filter(r => r.end <= selection.from || r.start >= selection.to).length}
                space={6000 - draft.length + selection.to - selection.from}
                onClose={() => {
                  select(undefined)
                  requestAnimationFrame(() => editor.current?.focus())
                }}
                onInsert={items => replace(selection.from, selection.to, items)} />}
              {reply && (
                <button className="room-chip" onClick={() => quote(undefined)}>
                  回复 {person(reply.sender)}：{(reply.body || reply.filename)?.slice(0, 28)} <X size={14} />
                </button>
              )}
              {file && (
                <button className="room-chip" onClick={() => attach(undefined)}>
                  {file.name}
                  <X size={14} />
                </button>
              )}
            </div>
            {roomProtocol >= 4 && (
              <button className="room-meeting" title="发起快速会议" disabled={busy} onClick={() => showQuick(true)}>
                <Zap size={18} strokeWidth={1.5} />快速会议
              </button>
            )}
            <div className="room-input">
              {!!refs.length && <div ref={backdrop} aria-hidden="true" className="room-highlight">
                <ReferenceText body={draft} refs={refs} />
              </div>}
              <textarea
                ref={editor}
                onScroll={e => { if (backdrop.current) backdrop.current.scrollTop = e.currentTarget.scrollTop }}
                value={draft}
                maxLength={6000}
                disabled={busy}
                aria-label="项目消息输入框"
                placeholder="输入消息，或拖入文件"
                aria-autocomplete="list"
                aria-controls={panel === 'mention' ? 'room-members' : undefined}
                aria-activedescendant={matches.length ? 'room-option-' + active : undefined}
                onBlur={() => { if (panel === 'mention') open('') }}
                onClick={() => { if (panel === 'mention') open('') }}
                onChange={(e) => {
                  write(e.target.value, adjustRefs(draft, e.target.value, e.target.selectionStart, refs))
                  if (panel === 'mention' || e.target.value[e.target.selectionStart - 1] === '@') suggest(e.target)
                  else open('')
                }}
                onPaste={(e) => {
                  if (e.clipboardData.files.length) {
                    e.preventDefault()
                    choose(e.clipboardData.files[0])
                  }
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  const el = e.currentTarget
                  const pos = el.selectionStart
                  if (pos === el.selectionEnd && (e.key === 'Backspace' || e.key === 'Delete')) {
                    const at = e.key === 'Backspace' ? pos - 1 : pos
                    const ref = refs.find(r => (r.start <= at && at < r.end) ||
                      (e.key === 'Backspace' && r.end === at && draft[at] === ' '))
                    if (ref) {
                      e.preventDefault()
                      return replace(ref.start, ref.end + Number(draft[ref.end] === ' '), '')
                    }
                  }
                  if (panel === 'mention') {
                    if (matches.length && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                      e.preventDefault()
                      highlight((active + (e.key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length)
                      return
                    }
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      if (matches.length) mention(matches[active][0])
                      else open('')
                      return
                    }
                    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) open('')
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void submit()
                  }
                }}
              />
            </div>
            <div className="room-send">
              <small>Shift + Enter 换行</small>
              <button
                className="project-btn primary"
                disabled={busy || (!draft.trim() && !file)}
                onClick={() => void submit()}
              >
                发送
              </button>
            </div>
          </div>
        )}
      </div>
      <aside className="room-side" aria-label="群成员">
        <div className="room-board">
          <button aria-expanded={board} onClick={() => setBoard(!board)}>
            群看板 <ChevronRight size={14} />
          </button>
          {board ? (
            <div className="room-progress">
              <span>
                目标计划已完成 {plans.filter((p) => p.stage === 'done').length} / {plans.length}
              </span>
              <span>
                任务已完成 {tasks.filter((t) => t.status === 'done').length} / {tasks.length}
              </span>
              {tasks
                .filter((t) => t.status !== 'done')
                .slice(0, 5)
                .map((t) => (
                  <span key={t.id} title={t.title}>
                    {t.title}
                  </span>
                ))}
            </div>
          ) : (
            <small>边聊边看工作进展</small>
          )}
        </div>
        <div className="room-side-head">
          <span>群成员 · {members.length}</span>
          <button title="查找群成员" onClick={() => setFilter(filter === undefined ? '' : undefined)}>
            <Search size={14} />
          </button>
          <button
            title={muted ? '关闭免打扰' : '开启免打扰'}
            onClick={() =>
              void api('mute', { muted: !muted })
                .then(() => {
                  mute(!muted)
                  refreshRoom()
                })
                .catch(reject)
            }
          >
            {muted ? <BellOff size={16} /> : <Bell size={16} />}
          </button>
        </div>
        {filter !== undefined && (
          <input
            className="room-filter"
            autoFocus
            placeholder="查找群成员"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setFilter(undefined)
            }}
          />
        )}
        <div className="room-roster">
          {members
            .filter((id) => !filter || person(id).toLowerCase().includes(filter.trim().toLowerCase()))
            .map((id) => (
              <button
                key={id}
                disabled={archived || id === me}
                aria-label={id === me ? person(id) + '（我）' : '提及 ' + mentionName(id)}
                title={id === me || archived ? person(id) : '点击 @' + mentionName(id)}
                onClick={() => mention(id)}
              >
                <User size={14} fill="currentColor" />
                <span>{person(id)}</span>
                {id === project.owner && <small>群主</small>}
              </button>
            ))}
        </div>
      </aside>
      {preview && (
        <button className="room-preview" title="关闭预览" onClick={() => view(undefined)}>
          <img src={preview.src} alt="图片预览" />
        </button>
      )}
    </div>
  )
}
