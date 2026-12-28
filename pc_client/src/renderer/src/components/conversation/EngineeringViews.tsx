import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { type Metric, type resultsFor, type traceFor } from '@core/reply_table'
import { appendToDraft } from './ReplyTools'

const format = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 6 })

export function Trace({
  rows,
  trace,
}: {
  rows: string[][]
  trace: NonNullable<ReturnType<typeof traceFor>>
}) {
  const { start, duration, ends, total } = trace
  const [selected, select] = useState<number>()
  const active = selected !== undefined && rows[selected] ? selected : duration.indexOf(Math.max(...duration))
  return (
    <div className="trace-view">
      <div className="chart-summary">
        <div>
          时间范围<strong>0 – {format(total)} ms</strong>
        </div>
        <div>
          {rows[active][0]}
          <b>
            {format(start[active])} – {format(ends[active])} ms
          </b>
        </div>
      </div>
      <div className="trace-axis" aria-hidden="true">
        <span>调用阶段</span>
        <span>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <i key={t}>{format(total * t)}</i>
          ))}
        </span>
        <span>耗时</span>
      </div>
      <div className="trace-rows">
        {rows.map(([label], i) => (
          <button type="button" key={i} aria-pressed={i === active} onClick={() => select(i)}>
            <span title={label}>{label}</span>
            <span className="trace-track">
              <i style={{ left: (start[i] / total) * 100 + '%', width: (duration[i] / total) * 100 + '%' }} />
            </span>
            <span>{format(duration[i])} ms</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function Trend({ rows, metric }: { rows: string[][]; metric: Metric }) {
  const [selected, select] = useState<number>()
  const { values, title, index } = metric
  const high = Math.max(...values)
  const peak = values.indexOf(high)
  const active = selected !== undefined && rows[selected] ? selected : values.length - 1
  const floor = Math.min(...values, 0)
  const range = Math.max(0, high) - floor
  const x = (i: number) => (i + 0.5) / values.length
  const y = (value: number) => (range ? 92 - 84 * ((value - floor) / range) : 50)
  const step = Math.ceil((rows.length - 1) / (rows[0][0].length > 5 ? 3 : 5))
  const ceiling = Math.max(0, high)
  const ticks = range ? [ceiling, (ceiling + floor) / 2, floor] : [0]
  return (
    <div className="trend-view">
      <div className="chart-summary">
        <div>
          {rows[active][0]} · {title}
          <strong>{rows[active][index]}</strong>
        </div>
        <div>
          峰值 · {rows[peak][0]}
          <b>{rows[peak][index]}</b>
        </div>
        <div>
          最低值<b>{rows[values.indexOf(Math.min(...values))][index]}</b>
        </div>
      </div>
      <div className="trend-plot">
        <div className="trend-axis" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ top: y(t) + '%' }}>
              {format(t)}
              {metric.suffix === '%' ? '%' : ''}
            </span>
          ))}
        </div>
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
          {ticks.map((t) => (
            <line
              key={t}
              x1={0}
              x2={100}
              y1={y(t)}
              y2={y(t)}
              stroke="#e1e8ec"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {floor < 0 && ceiling > 0 && (
            <line x1={0} x2={100} y1={y(0)} y2={y(0)} stroke="#aec3c5" vectorEffect="non-scaling-stroke" />
          )}
          <polyline
            points={values.map((v, i) => x(i) * 100 + ',' + y(v)).join(' ')}
            fill="none"
            stroke="#168778"
            strokeWidth="2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {rows.map(([time], i) => (
          <button
            type="button"
            key={i}
            aria-label={time + ' ' + rows[i][index]}
            aria-pressed={i === active}
            title={time + ' · ' + rows[i][index]}
            onClick={() => select(i)}
            onKeyDown={(e) => {
              const next = i + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0)
              if (next === i || !rows[next]) return
              e.preventDefault()
              select(next)
              e.currentTarget.parentElement!.querySelectorAll('button')[next].focus()
            }}
          >
            <i style={{ top: y(values[i]) + '%' }} />
            {(i === rows.length - 1 || (i % step === 0 && i <= rows.length - 1 - step / 2)) && (
              <span>{time}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

export function Results({
  header,
  rows,
  results,
}: {
  header: string[]
  rows: string[][]
  results: NonNullable<ReturnType<typeof resultsFor>>
}) {
  const [filter, setFilter] = useState('本表')
  const { labels, column } = results
  const groups = ['本表', ...new Set(labels)]
  const current = groups.includes(filter) ? filter : '本表'
  const visible = rows.filter((_, i) => current === '本表' || labels[i] === current)
  return (
    <div className="result-view">
      <div className="result-actions">
        {groups.map((label) => (
          <button
            type="button"
            key={label}
            data-outcome={label}
            aria-pressed={current === label}
            onClick={() => setFilter(label)}
          >
            {label} {label === '本表' ? rows.length : labels.filter((x) => x === label).length} 行
          </button>
        ))}
        {current !== '本表' && (
          <button
            type="button"
            className="result-follow"
            title="把筛选结果填入输入框"
            onClick={() =>
              appendToDraft(
                '请继续分析以下' +
                  current +
                  '项：\n' +
                  visible.map((row) => '- ' + row.join(' · ')).join('\n'),
              )
            }
          >
            追问这 {visible.length} 行 <ArrowUpRight size={14} />
          </button>
        )}
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {header.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) =>
              current === '本表' || labels[i] === current ? (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j} data-outcome={j === column ? labels[i] : undefined}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ) : null,
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
