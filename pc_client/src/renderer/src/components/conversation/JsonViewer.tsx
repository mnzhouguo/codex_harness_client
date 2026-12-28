import { useMemo, useState, useContext, useEffect } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { ReadingContext } from '../preview/reading'
import { SnippetLink } from './ReaderLink'
import { CodeBlock, CopyButton } from './ReplyTools'

type Field = { key: string; path: string; value: string; kind: string; level: number; branch: boolean }

function fieldsFor(source: string) {
  if (source.length > 80000) return
  const fields: Field[] = []
  function visit(node: object, parent: string, level: number) {
    if (level > 24) throw new Error()
    for (const [name, value] of Object.entries(node)) {
      if (
        fields.length >= 1000 ||
        (Number.isInteger(value) && !Number.isSafeInteger(value)) ||
        (typeof value === 'number' && !Number.isFinite(value))
      )
        throw new Error()
      const key = Array.isArray(node) ? '[' + name + ']' : name
      const path =
        parent +
        (Array.isArray(node)
          ? key
          : /^[\p{L}_$][\p{L}\d_$]*$/u.test(name)
            ? '.' + name
            : '[' + JSON.stringify(name) + ']')
      const branch = value !== null && typeof value === 'object'
      const count = branch ? Object.keys(value).length : 0
      fields.push({
        key,
        path,
        level,
        branch,
        kind: branch ? 'group' : value === null ? 'null' : typeof value,
        value: branch
          ? Array.isArray(value)
            ? '[' + count + ']'
            : '{' + count + '}'
          : JSON.stringify(value),
      })
      if (branch) visit(value, path, level + 1)
    }
  }
  try {
    const root = JSON.parse(source)
    if (root && typeof root === 'object') visit(root, '$', 0)
    return fields.length ? fields : undefined
  } catch {
    return
  }
}

export function JsonViewer({ source, reader = false }: { source: string; reader?: boolean }) {
  const { target, locate } = useContext(ReadingContext)
  const fields = useMemo(() => fieldsFor(source), [source])
  const [raw, setRaw] = useState(false)
  const [query, setQuery] = useState('')
  const [closed, setClosed] = useState(new Set<string>())
  const [selected, select] = useState('$')
  useEffect(() => {
    if (!reader || !fields) return
    const match = fields.find((f) => f.path === target?.anchor)
    setRaw(false)
    select(match?.path ?? '$')
    setQuery(match?.path ?? '')
  }, [target, fields, reader])
  useEffect(() => {
    if (!reader) return
    const field = !raw && fields?.find((f) => f.path === selected)
    locate(field ? { anchor: field.path, excerpt: field.branch ? '' : field.path + ' = ' + field.value } : {})
  }, [reader, fields, selected, locate, raw])
  if (!fields) return <CodeBlock language="json" source={source} readable={!reader} />
  if (!reader && (fields.length > 24 || source.length > 1800))
    return <SnippetLink language="json" source={source} card />
  const search = query.trim().toLowerCase()
  let folded = Infinity
  const visible = fields.filter((f) => {
    if (search) return f.path.toLowerCase() === search || (f.key + ' ' + f.value).toLowerCase().includes(search)
    if (f.level > folded) return false
    folded = closed.has(f.path) ? f.level : Infinity
    return true
  })
  function toggle(path: string) {
    const next = new Set(closed)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setClosed(next)
  }
  return (
    <section className="reply-widget json-view" aria-label="JSON 响应">
      <div className="widget-bar">
        <div className="widget-tabs">
          <button type="button" aria-pressed={!raw} onClick={() => setRaw(false)}>
            字段树
          </button>
          <button type="button" aria-pressed={raw} onClick={() => setRaw(true)}>
            原文
          </button>
        </div>
        {!raw && (
          <label className="field-search">
            <Search size={15} />
            <input
              type="search"
              aria-label="搜索字段或值"
              placeholder="搜索字段或值"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        )}
        {!reader && <SnippetLink language="json" source={source} />}
        <CopyButton text={source} label="复制 JSON" />
      </div>
      {raw ? (
        <pre>
          <code>{source}</code>
        </pre>
      ) : (
        <>
          <div className="field-list">
            {visible.map((f) => (
              <div
                key={f.path}
                className="field-row"
                data-selected={selected === f.path}
                style={{ paddingLeft: 10 + (search ? 0 : f.level * 18) }}
              >
                {f.branch && !search ? (
                  <button
                    type="button"
                    className="field-fold"
                    aria-label={(closed.has(f.path) ? '展开 ' : '收起 ') + f.path}
                    aria-expanded={!closed.has(f.path)}
                    onClick={() => toggle(f.path)}
                  >
                    <ChevronRight size={14} />
                  </button>
                ) : (
                  <i />
                )}
                <button
                  type="button"
                  className="field-item"
                  title={f.path}
                  aria-pressed={selected === f.path}
                  onClick={() => select(f.path)}
                >
                  <span>{search ? f.path : f.key || '""'}</span>
                  <span data-kind={f.kind}>{f.value}</span>
                </button>
              </div>
            ))}
            {!visible.length && <p role="status">没有匹配的字段或值</p>}
          </div>
          <div className="widget-bar field-foot">
            <span title={selected}>{selected}</span>
            {search && <small>{visible.length} 项匹配</small>}
            <CopyButton text={selected} label="复制字段路径" />
          </div>
        </>
      )}
    </section>
  )
}
