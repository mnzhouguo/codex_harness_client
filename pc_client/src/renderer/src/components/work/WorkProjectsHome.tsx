import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'
import { NewProjectDialog } from './NewProjectDialog'
import { MaterialIcon } from '../ui/MaterialIcon'

function HubIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="12" cy="12" r="2.2" />
      <circle cx="12" cy="4.2" r="1.5" />
      <circle cx="19.2" cy="8.2" r="1.5" />
      <circle cx="19.2" cy="15.8" r="1.5" />
      <circle cx="12" cy="19.8" r="1.5" />
      <circle cx="4.8" cy="15.8" r="1.5" />
      <circle cx="4.8" cy="8.2" r="1.5" />
      <path d="M12 6v3.6M17.6 9.2l-3.2 1.8M17.6 14.8l-3.2-1.8M12 18v-3.6M6.4 14.8l3.2-1.8M6.4 9.2l3.2 1.8" />
    </svg>
  )
}

const templates = [
  { id: 'product-req', title: '产品需求全流程', blurb: '从需求规划、PRD 到研发测试验收' },
  { id: 'market-research', title: '市场调研与竞品分析', blurb: '深度调研、竞品拆解、报告评审' },
  { id: 'team-kb', title: '团队知识库', blurb: '持续沉淀 SOP、经验和 FAQ' },
  { id: 'delivery', title: '项目交付', blurb: '管理客户需求、计划、风险和周报' },
  { id: 'bug-qa', title: 'Bug 跟踪 / 测试验收', blurb: '持续跟踪 Bug，统一测试用例和验收结论' },
  { id: 'harmony-policy', title: '鸿蒙政策与商机研判', blurb: '政策核验、商机研判与经营建议' },
]

export function WorkProjectsHome() {
  const work = useAppStore((s) => s.work)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  useEffect(() => {
    void window.api.workList().then((w) => useAppStore.setState({ work: w as never }))
  }, [])
  const projects = (work.projects ?? []).filter((p) =>
    String(p.title ?? '')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  const offline = Boolean(work.error)
  return (
    <div className="work-page projects-home">
      <div className="work-status">
        <span className={`dot ${offline ? 'danger' : ''}`} />
        <span>{work.error || (work.me ? '节点在线' : '连接任务平台…')}</span>
        <button type="button" className="ghost refresh" onClick={() => void window.api.workList()}>
          <MaterialIcon name="refresh" size={20} />
        </button>
      </div>
      <div className="projects-hero">
        <div>
          <h1>项目</h1>
          <p className="muted">多人协同，打造超级团队</p>
          <button type="button" className="ink-btn" onClick={() => setCreating(true)}>
            + 新建项目
          </button>
        </div>
        <svg className="hero-art" viewBox="0 0 220 140" aria-hidden>
          <g fill="none" stroke="#2a2a2a" strokeWidth="1.6" strokeLinecap="round">
            <circle cx="48" cy="48" r="7" />
            <path d="M48 56v22M38 70l10-8 10 8M41 96l7-18 7 18" />
            <circle cx="106" cy="42" r="7" />
            <path d="M106 50v22M96 64l10-8 10 8M99 90l7-18 7 18" />
            <circle cx="158" cy="52" r="7" />
            <path d="M158 60v22M148 74l10-8 10 8M151 100l7-18 7 18" />
            <rect x="188" y="38" width="22" height="28" rx="4" />
            <circle cx="195" cy="50" r="2" fill="#2a2a2a" />
            <circle cx="203" cy="50" r="2" fill="#2a2a2a" />
          </g>
          <g fill="none" stroke="#9ca3af" strokeWidth="1.2">
            <rect x="75" y="101" width="36" height="22" rx="3" />
            <circle cx="40" cy="31" r="10" />
            <path d="M121 25l29 14" />
          </g>
        </svg>
      </div>
      <div className="work-section-head">
        <h2>我的项目</h2>
        <label className="search-pill">
          <MaterialIcon name="search" size={18} />
          <input placeholder="搜索项目" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      {projects.length === 0 ? (
        <div className="empty-box">
          {query.trim() ? '没有匹配的项目' : '还没有项目。点击「新建项目」或从下方模板创建。'}
        </div>
      ) : (
        <div className="project-grid">
          {projects.map((p) => (
            <button
              key={String(p.id)}
              type="button"
              className="project-card"
              onClick={() => navigate(`/projects/${String(p.id)}`)}
            >
              {String(p.title ?? '未命名项目')}
            </button>
          ))}
        </div>
      )}
      <h2 className="templates-title">从模板创建</h2>
      <div className="template-grid">
        {templates.map((t) => (
          <button key={t.id} type="button" className="template-card" onClick={() => setCreating(true)}>
            <span className="template-icon">
              <HubIcon />
            </span>
            <span>
              <strong>{t.title}</strong>
              <span>{t.blurb}</span>
            </span>
          </button>
        ))}
      </div>
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
    </div>
  )
}
