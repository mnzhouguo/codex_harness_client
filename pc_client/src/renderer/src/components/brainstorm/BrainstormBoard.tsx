import { Lightbulb, Plus, Search, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { BrainstormSession } from '@shared/models/brainstorm_session'
import { useAppStore } from '../../stores/app_store'
import { MeetingDialog } from './MeetingDialog'
import './brainstorm.css'

export function meetingStatus(item: BrainstormSession) {
  if (item.organizing) return '整理中'
  if (item.status === 'committed') return '已入库'
  if (item.status === 'ended' && item.minutesMd) return '已整理'
  return item.transcript.trim() ? '待整理' : '草稿'
}

function subject(item: BrainstormSession) {
  if (item.title && item.title !== '头脑风暴') return item.title
  const heading = item.minutesMd.match(/^#\s+(.+)$/m)?.[1]?.trim()
  if (heading && heading !== '会议纪要') return heading
  return item.transcript.trim().slice(0, 64) || item.title || '未命名会议'
}

const date = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function meetingDate(item: BrainstormSession) {
  const time = Date.parse(item.updatedAt || item.createdAt || '')
  return Number.isFinite(time) ? date.format(time) : '—'
}

export function BrainstormBoard() {
  const items = useAppStore((s) => s.brainstorms)
  const [creating, setCreating] = useState(false)
  const [tab, setTab] = useState('全部')
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const rows = items
    .filter(
      (item) =>
        (tab === '全部' || tab === meetingStatus(item)) &&
        [item.title, item.projectTitle, item.transcript, item.minutesMd].some((v) =>
          v?.toLowerCase().includes(query.trim().toLowerCase()),
        ),
    )
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))

  return (
    <main className="work-page meetings">
      <header className="meeting-head">
        <h1>头脑风暴</h1>
        <label className="search-pill">
          <Search size={15} />
          <input
            aria-label="搜索会议"
            placeholder="搜索会议或项目"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button aria-label="清除搜索" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        <button className="ink-btn" onClick={() => setCreating(true)}>
          <Plus size={16} />
          新建
        </button>
      </header>
      <nav aria-label="会议状态" className="meeting-tabs">
        {['全部', '草稿', '待整理', '已整理', '已入库'].map((name) => (
          <button key={name} aria-pressed={name === tab} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
      </nav>
      {rows.length ? (
        <section className="meeting-list" aria-label="会议列表">
          <div className="meeting-row">
            <span>会议主题</span>
            <span>所属项目</span>
            <span>状态</span>
            <span>更新时间</span>
          </div>
          {rows.map((item) => (
            <button key={item.id} className="meeting-row" onClick={() => navigate('/brainstorm/' + item.id)}>
              <span>
                <Lightbulb size={17} />
                <span title={subject(item)}>{subject(item)}</span>
              </span>
              <span title={item.projectTitle}>{item.projectTitle || '未关联项目'}</span>
              <span>{meetingStatus(item)}</span>
              <time>{meetingDate(item)}</time>
            </button>
          ))}
        </section>
      ) : (
        <div className="meeting-empty" role="status">
          <Lightbulb size={50} strokeWidth={1.4} />
          {query ? '没有匹配的会议' : tab === '全部' ? '暂无头脑风暴' : '暂无' + tab + '的会议'}
        </div>
      )}
      {creating && <MeetingDialog onClose={() => setCreating(false)} />}
    </main>
  )
}
