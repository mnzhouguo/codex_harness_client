import { Bolt, Upload } from 'lucide-react'
import { useState } from 'react'
import { skillLabel, type ProjectSkill } from '@shared/models/project_skills'
import { ToolSearch } from './ToolSearch'
import { ToolOption } from './ToolOption'

export function SkillPicker({ skills, onPick, onAdd, onManage }: {
  skills: ProjectSkill[]
  onPick: (skill: ProjectSkill) => void
  onAdd: () => void
  onManage: () => void
}) {
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const matches = skills.filter(skill =>
    skill.name.toLowerCase().includes(search) || skill.description?.toLowerCase().includes(search))

  return <>
    <ToolSearch label="搜索技能" query={query} setQuery={setQuery}
      onEnter={() => matches.length && onPick(matches[0])} />
    <div className="tool-options tool-list" style={{ height: Math.max(1, skills.length) * 53 }}>
      {!matches.length && <p className="tool-empty" role="status">
        {skills.length ? '没有匹配的技能' : '当前对话没有可用技能'}
      </p>}
      {matches.map(skill => <ToolOption key={skill.id} id={skill.id} name={skillLabel(skill, skills)}
        description={skill.description || (skill.owner ? '专家专属技能' : '项目共享技能')}
        onClick={() => onPick(skill)} />)}
    </div>
    <div className="tool-footer">
      <button type="button" onClick={onAdd} title="选择 Markdown 文件，最多 32 KB"><Upload size={16} />从本地添加技能</button>
      <button type="button" onClick={onManage} title="管理当前项目的本地技能"><Bolt size={16} />管理技能</button>
    </div>
  </>
}
