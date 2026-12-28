function numeric(cell: string) {
  const match =
    /^([¥￥$€]?)([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*([%％a-zA-Z\u4e00-\u9fff]{0,6})$/.exec(cell)
  if (!match) return null
  const value = Number(match[2].replaceAll(',', ''))
  return Math.abs(value) <= Number.MAX_SAFE_INTEGER ? { value, prefix: match[1], suffix: match[3] } : null
}

export function metricsFor(header: string[], rows: string[][]) {
  if (rows.length < 2 || rows.length > 50) return []
  return header.flatMap((title, index) => {
    if (!index || !title) return []
    const cells = rows.map((row) => numeric(row[index]))
    const first = cells[0]
    if (!first || !cells.every((c) => c?.prefix === first.prefix && c.suffix === first.suffix)) return []
    return [{ title, index, values: cells.map((c) => c!.value), prefix: first.prefix, suffix: first.suffix }]
  })
}

export type Metric = ReturnType<typeof metricsFor>[number]

export function isTimeSeries(rows: string[][]) {
  if (rows.length < 3) return false
  // Equal spacing avoids implying that unequal sample intervals took the same time.
  const times = rows.map(([label]) => {
    const clock = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(label)
    if (clock) return +clock[1] * 3600 + +clock[2] * 60 + Number(clock[3] ?? 0)
    if (/^\d{4}-\d\d-\d\d$/.test(label)) return Date.parse(label)
    return NaN
  })
  const gap = times[1] - times[0]
  return gap > 0 && times.every((value, i) => value === times[0] + gap * i)
}

export function traceFor(metrics: Metric[], caption = '') {
  const unitInCaption = /单位\s*[:：为]?\s*(?:毫秒|ms\b)/i.test(caption)
  const milliseconds = metrics.filter(
    (m) =>
      !m.prefix &&
      m.values.every((v) => v >= 0) &&
      !/(?:\bs\b|\bsec\b|分钟|微秒|(?<!毫)秒)/i.test(m.title) &&
      (m.suffix ? /^(ms|毫秒)$/i.test(m.suffix) : unitInCaption || /(?:\bms\b|毫秒)/i.test(m.title)),
  )
  const start = milliseconds.find((m) => /^(?:起始|开始|偏移|相对开始|start|offset)/i.test(m.title))
  const duration = milliseconds.find((m) => /^(?:耗时|用时|持续|时长|duration|elapsed)/i.test(m.title))
  if (!start || !duration || start === duration) return
  const ends = start.values.map((s, i) => s + duration.values[i])
  const end = milliseconds.find((m) => /^(?:结束|完成时间|end)/i.test(m.title))
  if (end && ends.some((v, i) => Math.abs(v - end.values[i]) > 1e-6)) return
  const total = Math.max(...ends)
  if (total > 0 && total <= Number.MAX_SAFE_INTEGER)
    return { start: start.values, duration: duration.values, ends, total }
}

function outcome(text: string) {
  const status = text.replace(/^[✅❌⚠️⏭❎✔✘√×\s]+/u, '')
  if (/^(通过|成功|pass(?:ed)?|success)(?=$|[\s(（:：,，-])/i.test(status)) return '通过'
  if (/^(失败|未通过|错误|fail(?:ed)?|error)(?=$|[\s(（:：,，-])/i.test(status)) return '失败'
  if (/^(跳过|已跳过|skip(?:ped)?)(?=$|[\s(（:：,，-])/i.test(status)) return '跳过'
  if (/^(阻塞|未执行|待测|blocked|pending)(?=$|[\s(（:：,，-])/i.test(status)) return '未完成'
}

export function resultsFor(header: string[], rows: string[][]) {
  if (rows.length < 2 || rows.length > 200) return
  const column = header.findIndex((h) =>
    /^(?:(?:执行|测试|回归|运行|用例|构建)?(?:状态|结果)|status|result|outcome)$/i.test(h),
  )
  if (column < 1) return
  const labels = rows.map((row) => outcome(row[column] ?? ''))
  if (labels.every((l) => l !== undefined)) return { column, labels }
}
