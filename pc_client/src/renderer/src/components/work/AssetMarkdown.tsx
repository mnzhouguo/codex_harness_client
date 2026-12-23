import { useEffect, useRef, useState } from 'react'
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  editorViewOptionsCtx,
  rootCtx,
  serializerCtx,
} from '@milkdown/kit/core'
import { Plugin } from '@milkdown/kit/prose/state'
import { callCommand } from '@milkdown/kit/utils'
import {
  commonmark,
  turnIntoTextCommand,
  wrapInHeadingCommand,
  toggleStrongCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  wrapInBulletListCommand,
  wrapInOrderedListCommand,
  wrapInBlockquoteCommand,
  createCodeBlockCommand,
} from '@milkdown/kit/preset/commonmark'
import { gfm, insertTableCommand, toggleStrikethroughCommand } from '@milkdown/kit/preset/gfm'
import { history, undoCommand, redoCommand } from '@milkdown/kit/plugin/history'
import { clipboard } from '@milkdown/kit/plugin/clipboard'
import {
  Bold,
  Italic,
  Strikethrough,
  Code,
  CodeXml,
  List,
  ListOrdered,
  Quote,
  Table2,
  Undo2,
  Redo2,
} from 'lucide-react'
import '@milkdown/kit/prose/view/style/prosemirror.css'

const actions = [
  ['撤销', Undo2, undoCommand],
  ['重做', Redo2, redoCommand],
  ['加粗', Bold, toggleStrongCommand],
  ['斜体', Italic, toggleEmphasisCommand],
  ['删除线', Strikethrough, toggleStrikethroughCommand],
  ['无序列表', List, wrapInBulletListCommand],
  ['有序列表', ListOrdered, wrapInOrderedListCommand],
  ['引用', Quote, wrapInBlockquoteCommand],
  ['行内代码', Code, toggleInlineCodeCommand],
  ['代码块', CodeXml, createCodeBlockCommand],
  ['插入表格', Table2, insertTableCommand],
] as const

export default function AssetMarkdown({
  text,
  editable,
  onChange,
  autoFocus,
}: {
  text: string
  editable: boolean
  onChange: (s: string) => void
  autoFocus: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const [editor, setEditor] = useState<Editor>()
  const [error, setError] = useState(false)
  const [level, setLevel] = useState(0)
  const initial = useRef(text)
  const change = useRef(onChange)
  change.current = onChange
  useEffect(() => {
    let disposed = false
    const source = initial.current
    const prefix = source.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0] ?? ''
    const root = host.current!
    const instance = Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, root)
        ctx.set(defaultValueCtx, source.slice(prefix.length))
        ctx.set(editorViewOptionsCtx, {
          editable: () => editable,
          attributes: {
            'aria-label': 'Markdown 正文',
            role: 'textbox',
            'aria-multiline': 'true',
            spellcheck: 'false',
          },
          nodeViews: {
            image(node) {
              const dom = document.createElement('span')
              dom.className = 'asset-image-alt'
              dom.textContent = node.attrs.alt || '图片'
              return { dom }
            },
          },
          handleClick: (_, __, e) => {
            const link = (e.target as HTMLElement).closest('a')
            if (!link) return false
            e.preventDefault()
            if (
              /^https?:\/\//i.test(link.getAttribute('href') ?? '') &&
              (!editable || e.ctrlKey || e.metaKey)
            )
              window.open(link.href, '_blank', 'noopener,noreferrer')
            return true
          },
          plugins: [
            new Plugin({
              view(view) {
                const serialize = ctx.get(serializerCtx)
                const original = serialize(view.state.doc)
                let last = original
                return {
                  update(next, prev) {
                    if (disposed || !editable) return
                    const { doc, selection } = next.state
                    setLevel(Number(selection.$from.parent.attrs.level) || 0)
                    if (doc !== prev.doc) {
                      const value = serialize(doc)
                      if (value === last) return
                      last = value
                      change.current(value === original ? source : prefix + value)
                    }
                  },
                }
              },
            }),
          ],
        })
      })
      .use(commonmark)
      .use(gfm)
      .use(history)
      .use(clipboard)
    const ready = instance
      .create()
      .then(() => {
        if (disposed) return
        setEditor(instance)
        const view = instance.ctx.get(editorViewCtx)
        setLevel(Number(view.state.selection.$from.parent.attrs.level) || 0)
        if (autoFocus && editable) view.focus()
      })
      .catch(() => {
        if (!disposed) setError(true)
      })
    return () => {
      disposed = true
      void ready.then(() => instance.destroy())
    }
  }, [editable, autoFocus])
  if (error)
    return (
      <div className="preview-status" role="alert">
        无法解析此 Markdown，请下载原文件检查格式。
      </div>
    )
  function focus() {
    editor?.ctx.get(editorViewCtx).focus()
  }
  return (
    <div className="asset-markdown">
      {editable && (
        <div className="markdown-tools" role="toolbar" aria-label="文档格式">
          <select
            aria-label="段落样式"
            value={level}
            disabled={!editor}
            onChange={(event) => {
              const value = Number(event.target.value)
              if (value) editor?.action(callCommand(wrapInHeadingCommand.key, value))
              else editor?.action(callCommand(turnIntoTextCommand.key))
              focus()
            }}
          >
            <option value={0}>正文</option>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option value={n} key={n}>
                标题 {n}
              </option>
            ))}
          </select>
          {actions.map(([label, Icon, command]) => (
            <button
              key={label}
              type="button"
              disabled={!editor}
              aria-label={label}
              title={label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                editor?.action(callCommand(command.key))
                focus()
              }}
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
      )}
      <div
        className="asset-paper md-body"
        ref={host}
        onClick={(e) => {
          if (e.target === host.current) focus()
        }}
      />
    </div>
  )
}
