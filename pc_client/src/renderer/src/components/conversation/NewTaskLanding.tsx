import { useState } from 'react'
import { useAppStore } from '../../stores/app_store'
import { MaterialIcon } from '../ui/MaterialIcon'
import { ChatComposer } from './ChatComposer'

const topics: Record<string, string[]> = {
  项目规划: ['帮我创建一个鸿蒙生态相关项目并写清目标与验收标准', '按经营目标拆本周可领取任务与依赖'],
  应用适配: ['分析横竖屏切换时的布局问题', '整理需要适配的组件清单'],
  代码开发: ['检查当前工程的构建配置', '为当前改动编写测试'],
  真机验证: ['生成平板真机测试清单', '整理缺陷复现步骤和测试证据'],
  交付验收: ['对照验收标准检查交付材料', '整理待确认事项'],
  项目复盘: ['汇总本周项目进展', '提炼可复用的项目经验'],
}
const suggestions = [topics.项目规划[0], topics.应用适配[0], topics.真机验证[0], topics.项目复盘[0]]
export function NewTaskLanding() {
  const id = useAppStore((s) => s.activeId)
  const [topic, select] = useState('')
  const project = useAppStore((s) => s.conversations.find((c) => c.id === s.activeId)?.environment.project)
  const edit = useAppStore((s) => s.editDraft)
  return (
    <div className="landing">
      <h1>{project?.taskTitle || project?.projectTitle || '今天想完成什么？'}</h1>
      <div className="topics">
        {Object.keys(topics).map((t) => (
          <button key={t} aria-pressed={t === topic} onClick={() => select(t === topic ? '' : t)}>
            {t}
          </button>
        ))}
      </div>
      <ChatComposer expanded />
      <div className="suggestions">
        {(topic
          ? topics[topic]
          : project
            ? ['根据验收标准分析问题，列出修改步骤和验证风险', '检查当前工作目录的改动，生成真机测试清单']
            : suggestions
        ).map((text) => (
          <button
            key={text}
            type="button"
            className="suggestion"
            onClick={() => {
              if (!id) return
              const current = useAppStore.getState().drafts[id]?.text
              edit(id, { text: current ? current + '\n' + text : text })
              document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
            }}
          >
            <span>{text}</span>
            <MaterialIcon name="arrowOutward" size={16} />
          </button>
        ))}
      </div>
    </div>
  )
}
