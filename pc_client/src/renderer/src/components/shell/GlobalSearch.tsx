import { AppDialog } from '../AppDialog'
import { skillNames } from '../conversation/SkillTag'
import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { hasUserMessage, useAppStore } from '../../stores/app_store'

export function GlobalSearch({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState(0)
  const [index, setIndex] = useState(0)
  const navigate = useNavigate()
  const { conversations, work } = useAppStore()
  const tabs = ['全部', '对话', '项目', '任务']
  const rows = [
    ...conversations
      .filter((c) => !c.archived && hasUserMessage(c))
      .map((c) => ({
        tab: 1,
        name: skillNames(c.title),
        run: async () => {
          useAppStore.getState().hydrate((await window.api.selectConversation(c.id)))
          navigate('/')
        },
      })),
    ...(work.projects ?? []).flatMap((p) => [
      { tab: 2, name: String(p.title), run: () => navigate('/projects/' + p.id) },
      ...((p.tasks ?? []) as { id: string; title: string }[]).map((t) => ({
        tab: 3,
        name: t.title + ' · ' + p.title,
        run: () => navigate('/projects/' + p.id + '?task=' + encodeURIComponent(t.id)),
      })),
    ]),
  ].filter(
    (r) =>
      query.trim() && (!tab || tab === r.tab) && r.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  useEffect(() => {
    dialog.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [index])
  function jump(i: number) {
    if (rows[i]) {
      void rows[i].run()
      close()
    }
  }
  function select(i: number) {
    setTab(i)
    setIndex(0)
  }
  return (
    <AppDialog
      ref={dialog}
      className="global-search"
      title="搜索"
      onClose={close}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault()
          jump(index)
        }
        if (e.ctrlKey && ['ArrowRight', 'ArrowLeft'].includes(e.key)) {
          e.preventDefault()
          select((tab + (e.key === 'ArrowRight' ? 1 : 3)) % 4)
        }
        if (rows.length && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault()
          setIndex((index + (e.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length)
        }
      }}
    >
      <label>
        <Search size={16} />
        <input
          autoFocus
          aria-label="搜索关键词"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setIndex(0)
          }}
        />
      </label>
      <nav>
        {tabs.map((t, i) => (
          <button key={t} aria-pressed={tab === i} onClick={() => select(i)}>
            {t}
          </button>
        ))}
      </nav>
      <section>
        {rows.length ? (
          rows.map((r, i) => (
            <button key={i} aria-current={index === i} onClick={() => jump(i)}>
              {r.name}
            </button>
          ))
        ) : (
          <p>
            <Search size={56} />
            {query ? '没有匹配的结果' : '输入关键字进行检索'}
          </p>
        )}
      </section>
      <footer>↑↓ 上下切换　 ↵ 打开　 Ctrl + ← → 切换类别　 Esc 关闭窗口</footer>
    </AppDialog>
  )
}
