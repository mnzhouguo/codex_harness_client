import { useState } from 'react'
import {
  ArrowUpRight,
  Presentation,
  BookOpenCheck,
  ChartColumn,
  CodeXml,
  ListChecks,
  NotebookPen,
  RefreshCw,
  SlidersHorizontal,
  FilePenLine,
  Workflow,
  Activity,
  ClipboardCheck,
} from 'lucide-react'
import { activeConversation, useAppStore } from '../../stores/app_store'
import { ChatComposer } from './ChatComposer'
import { Mascot } from './Mascot'
import { appendToDraft } from './ReplyTools'

const starters = [
  {
    icon: Workflow,
    title: '画架构图',
    detail: '梳理模块和调用关系',
    prompt: '请在对话里画出系统架构图，标清模块职责、调用方向和数据流。系统说明如下\n',
  },
  {
    icon: BookOpenCheck,
    title: '评审需求',
    detail: '核对范围和验收标准',
    prompt: '请评审我引用的需求文档，标出范围冲突、遗漏场景和无法验证的验收标准，给出对应的原文出处。\n',
  },
  {
    icon: Presentation,
    title: '核对方案',
    detail: '对照客户材料与交付承诺',
    prompt: '请对照我引用的方案和汇报材料，检查交付范围、时间和指标是否一致，列出需要确认的出处。\n',
  },
  {
    icon: CodeXml,
    title: '检查代码',
    detail: '复查改动并设计测试',
    prompt: '检查当前工程的改动，指出最可能出现的回归问题，并给出可执行的测试清单。',
  },
  {
    icon: ChartColumn,
    title: '分析数据',
    detail: '对比各月业绩变化',
    prompt: '请用表格对比以下各月的业绩，指出变化最大的月份和可能的原因。\n',
  },
  {
    icon: Activity,
    title: '排查性能',
    detail: '定位慢调用和并行耗时',
    prompt: '帮我还原一次请求中各阶段的时间线，找出瓶颈和可以并行的步骤。各阶段的起始偏移和耗时如下\n',
  },
  {
    icon: ClipboardCheck,
    title: '分析回归结果',
    detail: '区分失败项和跳过项',
    prompt: '请逐项核对这轮回归结果，区分失败和未执行的用例，建议排查顺序。测试记录如下\n',
  },
  {
    icon: ListChecks,
    title: '整理会议',
    detail: '提取决策和行动清单',
    prompt: '从以下会议记录提取已定事项，用可勾选的清单列出待办、负责人和截止日期。\n',
  },
  {
    icon: FilePenLine,
    title: '润色文稿',
    detail: '逐行对照修改前后',
    prompt: '请精简下面的文稿，保留关键事实，用 diff 展示原稿与修订稿的差异。\n',
  },
  {
    icon: SlidersHorizontal,
    title: '试算预算',
    detail: '按人数调整活动开支',
    prompt: '帮我做一个能调整人数和单价的活动预算试算。预计 30 人，餐费每人 60 元，场地费固定 800 元。',
  },
  {
    icon: NotebookPen,
    title: '规划项目',
    detail: '拆解目标和验收标准',
    prompt: '根据以下项目目标，列出阶段任务、依赖关系和验收标准。\n',
  },
]

const projectStarters = [
  {
    icon: ListChecks,
    title: '拆解任务',
    detail: '梳理依赖和验收标准',
    prompt: '结合当前项目目标，列出可执行的任务清单、依赖关系和验收标准。',
  },
  {
    icon: ChartColumn,
    title: '项目复盘',
    detail: '对比目标计划和实际进度',
    prompt: '根据当前项目资料，对比目标计划与实际进度，标明延期风险和待确认项。',
  },
  {
    icon: NotebookPen,
    title: '交付验收',
    detail: '检查材料和缺失项',
    prompt: '对照验收标准检查当前交付材料，把缺失的内容列为待办清单。',
  },
]

export function NewTaskLanding() {
  const [group, setGroup] = useState(0)
  const project = useAppStore((s) => activeConversation(s)?.environment.project)
  const starting = useAppStore((s) => s.turnRunning && s.runStates[s.activeId ?? ''])
  const examples =
    project && !group ? projectStarters : [0, 1, 2].map((i) => starters[(group * 3 + i) % starters.length])
  return (
    <div className="landing">
      <div className="welcome-mark">
        <Mascot size={68} />
      </div>
      <h1>{project?.taskTitle || project?.projectTitle || '今天想完成什么？'}</h1>
      <ChatComposer expanded />
      {starting ? (
        <div className="preparing" role="status">
          {starting === '执行中' ? '正在准备对话…' : starting}
        </div>
      ) : (
        <>
          <div className="starter-head">
            {project ? '围绕当前项目提问' : '试试这样开始'}
            <button type="button" onClick={() => setGroup((group + 1) % Math.ceil(starters.length / 3))}>
              <RefreshCw size={13} />
              换一组
            </button>
          </div>
          <div className="suggestions">
            {examples.map(({ icon: Icon, title, detail, prompt }) => (
              <button key={title} type="button" className="suggestion" onClick={() => appendToDraft(prompt)}>
                <Icon size={21} />
                <strong>{title}</strong>
                <span>{detail}</span>
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
