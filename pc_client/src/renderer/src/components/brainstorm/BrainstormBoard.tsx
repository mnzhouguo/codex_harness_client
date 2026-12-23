import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../stores/app_store'
import { MaterialIcon } from '../ui/MaterialIcon'

function statusLabel(status?: string): string {
  if (status === 'live') return '进行中'
  if (status === 'ended') return '待确认'
  if (status === 'committed') return '已入库'
  return '草稿'
}

function fmt(iso?: string): string {
  if (!iso) return ''
  const t = new Date(iso)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${t.getMonth() + 1}/${t.getDate()} ${two(t.getHours())}:${two(t.getMinutes())}`
}

export function BrainstormBoard() {
  const items = useAppStore((s) => s.brainstorms)
  const navigate = useNavigate()
  return (
    <div className="work-page brainstorm-list">
      <div className="work-section-head">
        <h1>头脑风暴</h1>
        <button type="button" className="accent-btn" disabled title="当前版本尚未接入会议创建">
          <MaterialIcon name="add" size={18} /> 新建头脑风暴
        </button>
      </div>
      {items.length === 0 ? (
        <div className="brainstorm-empty">暂无头脑风暴</div>
      ) : (
        <ul className="brainstorm-items">
          {items.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => {
                  void window.api.brainstormSelect(s.id)
                  navigate(`/brainstorm/${s.id}`)
                }}
              >
                <span style={s.status === 'live' ? { color: '#f04438' } : undefined}>
                  <MaterialIcon name={s.status === 'live' ? 'mic' : 'lightbulbOutline'} size={18} />
                </span>
                <span>
                  <strong>{s.title}</strong>
                  <small>
                    {s.projectTitle || '未关联项目'} · {statusLabel(s.status)} · {fmt(s.updatedAt ?? s.createdAt)}
                  </small>
                </span>
                <MaterialIcon name="chevronRight" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
