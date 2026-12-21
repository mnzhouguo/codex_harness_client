import { MaterialIcon } from '../ui/MaterialIcon'
import { ChatComposer } from './ChatComposer'

const suggestions = [
  '帮我创建一个鸿蒙生态相关项目并写清目标与验收标准',
  '按经营目标拆本周可领取任务与依赖',
]

export function NewTaskLanding({
  draft,
  onPick,
}: {
  draft: string
  onPick: (text: string) => void
}) {
  return (
    <div className="landing">
      <h1>鸿蒙 AI 大脑，我帮你</h1>
      <p className="faint">加入项目后，这里会按各项目角色生成快捷入口</p>
      <ChatComposer expanded draft={draft} onDraft={onPick} />
      <div className="suggestions">
        {suggestions.map((text) => (
          <button key={text} type="button" className="suggestion" onClick={() => onPick(text)}>
            <span>{text}</span>
            <MaterialIcon name="arrowOutward" size={16} />
          </button>
        ))}
      </div>
    </div>
  )
}
