import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, Copy, RotateCcw } from 'lucide-react'
import { SnippetLink } from './ReaderLink'
import { calculateReply } from '@core/reply_calculator'
import { useAppStore } from '../../stores/app_store'

export function appendToDraft(text: string) {
  const { activeId, editDraft, drafts } = useAppStore.getState()
  if (!activeId) return
  editDraft(activeId, { text: [drafts[activeId]?.text, text].filter(Boolean).join('\n'), error: '' })
  const box = document.querySelector<HTMLTextAreaElement>('.composer textarea')
  box?.focus()
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 1800)
    return () => clearTimeout(timer)
  }, [notice])
  return (
    <button
      type="button"
      className="copy-action"
      title={label}
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setNotice('已复制')
        } catch {
          setNotice('请手动复制')
        }
      }}
    >
      {notice === '已复制' ? <Check size={15} /> : <Copy size={15} />}
      {notice && <span role="status">{notice}</span>}
    </button>
  )
}

export function Calculator({ source, streaming }: { source: string; streaming: boolean }) {
  const [edits, change] = useState(new Map<string, number>())
  const calc = calculateReply(source, edits)
  if (!calc) {
    if (streaming)
      return (
        <div className="reply-widget widget-bar" role="status">
          正在准备试算…
        </div>
      )
    return <CodeBlock language="calc" source={source} />
  }
  const format = ({ value, unit }: { value: number; unit: string }) =>
    Number.isFinite(value) ? value.toLocaleString('zh-CN', { maximumFractionDigits: 6 }) + unit : '无法计算'
  const summary = [...calc.sliders, ...calc.results].map((row) => row.label + ' ' + format(row)).join('\n')
  return (
    <section className="reply-widget calculator" aria-label="交互试算">
      <div className="widget-bar">
        <strong>试算</strong>
        <button
          type="button"
          title="将当前参数与结果填入输入框"
          onClick={() => appendToDraft('按以下试算结果继续：\n' + summary + '\n')}
        >
          引用结果
          <ArrowUpRight size={14} />
        </button>
        <button type="button" title="重置参数" disabled={!edits.size} onClick={() => change(new Map())}>
          <RotateCcw size={14} />
        </button>
        <CopyButton label="复制试算结果" text={summary} />
      </div>
      {calc.sliders.map((row) => (
        <label key={row.label}>
          {row.label}
          <input
            type="range"
            aria-label={row.label}
            min={row.min}
            max={row.max}
            value={row.value}
            step={row.step}
            onChange={(e) => change(new Map(edits).set(row.label, e.target.valueAsNumber))}
          />
          <b>{format(row)}</b>
        </label>
      ))}
      <div className="calc-results">
        {calc.results.map((row) => (
          <div key={row.label}>
            {row.label}
            <strong>{format(row)}</strong>
            <small>{row.formula}</small>
          </div>
        ))}
      </div>
    </section>
  )
}

export function CodeBlock({ language, source, readable = false }: { language: string; source: string; readable?: boolean }) {
  const [mode, select] = useState('差异')
  const diff = /^(diff|patch)$/i.test(language)
  if (readable && !diff && (source.length > 1800 || source.split('\n').length > 16))
    return <div className="snippet-row">
      <SnippetLink language={language} source={source} card />
      <CopyButton text={source} label="复制代码" />
    </div>
  const lines = diff ? source.split('\n') : []
  const kind = (line: string) =>
    /^(?:@@|diff |index |--- |\+\+\+ |\\ )/.test(line)
      ? 'meta'
      : line.startsWith('+')
        ? 'add'
        : line.startsWith('-')
          ? 'remove'
          : ''
  const display =
    !diff || mode === '差异'
      ? source
      : lines
          .filter((line) => !['meta', mode === '原稿' ? 'add' : 'remove'].includes(kind(line)))
          .map((line) => line.replace(/^[+ -]/, ''))
          .join('\n')
  return (
    <section className="reply-widget code-block">
      <div className="widget-bar">
        {diff ? (
          <div className="widget-tabs">
            {['差异', '原稿', '修订稿'].map((tab) => (
              <button type="button" key={tab} aria-pressed={mode === tab} onClick={() => select(tab)}>
                {tab}
              </button>
            ))}
          </div>
        ) : (
          <strong>{language || '文本'}</strong>
        )}
        {readable && <SnippetLink language={language} source={display} />}
        <CopyButton text={display} label={diff ? '复制当前视图' : '复制代码'} />
      </div>
      <pre>
        <code>
          {diff && mode === '差异'
            ? lines.map((line, i) => (
                <span key={i} data-change={kind(line)}>
                  {line}
                  {i < lines.length - 1 && '\n'}
                </span>
              ))
            : display}
        </code>
      </pre>
    </section>
  )
}
