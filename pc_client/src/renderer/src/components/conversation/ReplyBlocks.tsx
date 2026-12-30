import { createContext, useContext, useState, type ReactNode } from 'react'
import type { Components, ExtraProps } from 'react-markdown'
import { ArrowUpRight, ChartNoAxesColumn, Table2 } from 'lucide-react'
import { Calculator, CodeBlock, CopyButton, appendToDraft } from './ReplyTools'
import { Diagram } from './Diagram'
import { isTimeSeries, metricsFor, resultsFor, traceFor } from '@core/reply_table'
import { Results, Trace, Trend } from './EngineeringViews'
import { SnippetLink } from './ReaderLink'
import { JsonViewer } from './JsonViewer'

type Element = NonNullable<ExtraProps['node']>
const elements = (node?: Element) =>
  node?.children.filter((child): child is Element => child.type === 'element') ?? []
function content(node: Element): string {
  return node.children
    .map((child) => (child.type === 'element' ? content(child) : child.type === 'text' ? child.value : ''))
    .join('')
}

export const ReplyContext = createContext({ text: '', streaming: false })

function Code({ node }: ExtraProps) {
  const { text, streaming } = useContext(ReplyContext)
  const code = elements(node)[0]
  if (!code) return null
  const language = String(code.properties.className ?? '').replace(/^language-/, '')
  const source = content(code).replace(/\n$/, '')
  const open =
    streaming &&
    !text.slice(node?.position?.end.offset).trim() &&
    !/(?:^|\n)[ \t]*(?:`{3,}|~{3,})\s*$/.test(text)
  if (!open && /^(html?|md|markdown)$/i.test(language))
    return <SnippetLink language={language} source={source} card />
  if (!open && /^json$/i.test(language)) return <JsonViewer key={source} source={source} />
  if (
    /^(mermaid|mmd)$/i.test(language) ||
    (!language &&
      /^\s*(?:graph (?:TD|LR|TB|BT|RL)|flowchart|architecture-beta|sequenceDiagram|classDiagram|erDiagram|stateDiagram(?:-v2)?|gantt)\b/.test(
        source,
      ))
  ) {
    return <Diagram key={source} source={source} streaming={open} />
  }
  return language === 'calc' ? (
    <Calculator source={source} streaming={streaming} />
  ) : (
    <CodeBlock language={language} source={source} readable={!open} />
  )
}

function DataTable({ node, children }: ExtraProps & { children?: ReactNode }) {
  const { text, streaming } = useContext(ReplyContext)
  const [column, choose] = useState<number | null>(null)
  const [selected, select] = useState<number | null>(null)
  const [view, setView] = useState('')
  const [header, ...data] = elements(node)
    .flatMap((section) => elements(section))
    .map((row) => elements(row).map((cell) => content(cell).trim()))
  if (!header || !data.length) return <table>{children}</table>
  // Only chart complete rows. A half-written row still belongs in the source table.
  const incomplete = streaming && node?.position?.end.offset === text.length && !text.trimEnd().endsWith('|')
  const rows = incomplete ? data.slice(0, -1) : data
  const metrics = metricsFor(header, rows)
  const results = resultsFor(header, rows)
  const offset = node?.position?.start.offset ?? 0
  const caption = text
    .slice(Math.max(0, offset - 180), offset)
    .trimEnd()
    .split('\n')
    .at(-1)
  const trace = traceFor(metrics, caption)
  const special = results ? '结果' : trace ? '瀑布图' : metrics.length && isTimeSeries(rows) ? '趋势' : ''
  const metric = metrics.find((m) => m.index === column) ?? metrics[0]
  const active = Math.min(selected ?? rows.length - 1, rows.length - 1)
  const tabs = ['表格', special, metric ? '图表' : ''].filter(Boolean)
  const initial = special || (metric && header.length === 2 && rows.length <= 10 ? '图表' : '表格')
  const current = tabs.includes(view) ? view : initial
  const min = metric ? Math.min(0, ...metric.values) : 0
  const max = metric ? Math.max(0, ...metric.values) : 0
  const range = max - min || 1
  const delta = metric && metric.values[active] - metric.values[0]
  const tsv = [header, ...data].map((row) => row.join('\t')).join('\n')
  return (
    <section className="reply-widget data-block">
      <div className="widget-bar">
        {tabs.length > 1 ? (
          <div className="widget-tabs">
            {tabs.map((tab) => (
              <button type="button" key={tab} aria-pressed={tab === current} onClick={() => setView(tab)}>
                {tab === '表格' ? (
                  <Table2 size={14} />
                ) : tab === '图表' ? (
                  <ChartNoAxesColumn size={15} />
                ) : null}
                {tab}
              </button>
            ))}
          </div>
        ) : (
          <span className="sr-only">{data.length} 行数据</span>
        )}
        {(current === '趋势' || current === '图表') && metrics.length > 1 && (
          <select aria-label="图表指标" value={metric.index} onChange={(e) => choose(Number(e.target.value))}>
            {metrics.map((m) => (
              <option key={m.index} value={m.index}>
                {m.title}
              </option>
            ))}
          </select>
        )}
        <CopyButton label="复制表格" text={tsv} />
      </div>
      {current === '结果' && results ? (
        <Results header={header} rows={rows} results={results} />
      ) : current === '瀑布图' && trace ? (
        <Trace rows={rows} trace={trace} />
      ) : current === '趋势' ? (
        <Trend rows={rows} metric={metric} />
      ) : current === '图表' ? (
        <div className="metric-chart">
          <div className="chart-summary">
            <div>
              {rows[active][0]} · {metric.title}
              <strong>{rows[active][metric.index]}</strong>
            </div>
            {active > 0 && (
              <div>
                相比 {rows[0][0]}
                <b>
                  {delta > 0 ? '+' : ''}
                  {metric.prefix}
                  {delta.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}
                  {/^[%％]$/.test(metric.suffix) ? ' 个百分点' : metric.suffix}
                </b>
              </div>
            )}
          </div>
          <div className="chart-rows">
            {rows.map((row, i) => {
              const value = metric.values[i]
              return (
                <button key={i} type="button" aria-pressed={active === i} onClick={() => select(i)}>
                  <span title={row[0]}>{row[0]}</span>
                  <span className="bar-track">
                    <i
                      style={{
                        left: ((Math.min(value, 0) - min) / range) * 100 + '%',
                        width: (Math.abs(value) / range) * 100 + '%',
                      }}
                    />
                    {min < 0 && <em style={{ left: (-min / range) * 100 + '%' }} />}
                  </span>
                  <span>{row[metric.index]}</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="table-scroll">
          <table>{children}</table>
        </div>
      )}
    </section>
  )
}

const TaskState = createContext<{ checked: Map<Element, boolean>; toggle: (item: Element) => void } | null>(
  null,
)

function TaskList({
  node,
  children,
  className,
  ...props
}: ExtraProps & React.HTMLAttributes<HTMLUListElement>) {
  const [changes, set] = useState(new Map<number, boolean>())
  const List = node?.tagName === 'ol' ? 'ol' : 'ul'
  const list = (
    <List {...props} className={className}>
      {children}
    </List>
  )
  if (!className?.includes('contains-task-list')) return list
  const checked = new Map<Element, boolean>()
  for (const item of elements(node)) {
    const child = elements(item)[0]
    const input = child?.tagName === 'p' ? elements(child)[0] : child
    if (input?.tagName === 'input')
      checked.set(item, changes.get(item.position!.start.offset!) ?? !!input.properties.checked)
  }
  const pending = [...checked].filter(([, done]) => !done).map(([item]) => content(item).trim())
  const done = checked.size - pending.length
  const toggle = (item: Element) =>
    set(new Map(changes).set(item.position!.start.offset!, !checked.get(item)))
  return (
    <section className="reply-widget checklist">
      <div className="widget-bar">
        <strong>
          已完成 {done} / {checked.size}
        </strong>
        <progress aria-label="清单进度" max={checked.size} value={done} />
        {pending.length > 0 && (
          <button
            type="button"
            title="将未完成项填入输入框"
            onClick={() => appendToDraft('请继续处理以下事项：\n- ' + pending.join('\n- '))}
          >
            继续处理
            <ArrowUpRight size={14} />
          </button>
        )}
      </div>
      <TaskState.Provider value={{ checked, toggle }}>{list}</TaskState.Provider>
    </section>
  )
}

function TaskItem({ node, children, ...props }: ExtraProps & React.LiHTMLAttributes<HTMLLIElement>) {
  const tasks = useContext(TaskState)
  if (!node || !tasks?.checked.has(node)) return <li {...props}>{children}</li>
  return (
    <li {...props}>
      <input
        type="checkbox"
        aria-label={content(node).trim()}
        checked={tasks.checked.get(node)}
        onChange={() => tasks.toggle(node)}
      />
      {children}
    </li>
  )
}

// Stable component types keep local edits intact when another delta extends the same answer.
export const replyBlocks: Components = {
  table: DataTable,
  pre: Code,
  ul: TaskList,
  ol: TaskList,
  li: TaskItem,
  input: () => null,
}
