import { useScrollMemory } from '../preview/ReadingMemory'
import { useEffect, useRef, useState } from 'react'
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  editorViewOptionsCtx,
  rootCtx,
  serializerCtx,
} from '@milkdown/kit/core'
import { Plugin, TextSelection } from '@milkdown/kit/prose/state'
import { Fragment, Slice, type Node } from '@milkdown/kit/prose/model'
import { DocumentOutline } from '../preview/DocumentOutline'
import { readDataUrl } from './assetFiles'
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
  ImagePlus,
  Undo2,
  Redo2,
} from 'lucide-react'
import '@milkdown/kit/prose/view/style/prosemirror.css'

type Heading = { pos: number; depth: number; label: string }

function headingsOf(doc: Node) {
  const headings: Heading[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      headings.push({ pos, depth: node.attrs.level - 1, label: node.textContent.trim() || '未命名标题' })
    }
    return !node.isTextblock
  })
  return headings
}

const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

function imageView(node: Node) {
  const { src, alt, title } = node.attrs
  if (!imageTypes.some((type) => src.startsWith('data:' + type + ';base64,'))) {
    const dom = document.createElement('span')
    dom.textContent = alt || '未嵌入的图片'
    dom.title = '请使用插入图片或粘贴截图，将图片嵌入文档'
    return { dom }
  }
  const dom = document.createElement('img')
  dom.alt = alt || '图片'
  dom.title = title || alt
  dom.onerror = () => {
    dom.alt = '图片无法显示，请重新插入'
  }
  dom.src = src
  return { dom }
}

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
  useScrollMemory(host,!!editor)
  const [error, setError] = useState(false)
  const [level, setLevel] = useState(0)
  const [headings, setHeadings] = useState<Heading[]>([])
  const [current, setCurrent] = useState(-1)
  const [imageError, setImageError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const initial = useRef(text)
  const change = useRef(onChange)
  change.current = onChange
  const prefix = initial.current.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0] ?? ''

  async function insertImages(instance: Editor, files: File[], position?: number) {
    const view = instance.ctx.get(editorViewCtx)
    if (!view.editable || !files.length) return
    const { doc, selection, schema } = view.state
    setImageError('')
    try {
      if (files.some((f) => !imageTypes.includes(f.type))) throw Error('请选择 PNG、JPEG、GIF 或 WebP 图片')
      const images = await Promise.all(
        files.map(async (file) => {
          const src = await readDataUrl(file)
          const image = new Image()
          image.src = src
          await image.decode().catch(() => {
            throw Error('无法读取图片 ' + file.name)
          })
          return schema.nodes.image.create({ src, alt: file.name })
        }),
      )
      if (view.isDestroyed || !view.editable) return
      if (doc !== view.state.doc) throw Error('文档已改变，请重新插入图片。')
      const tr = view.state.tr.setSelection(
        position == null ? selection : TextSelection.near(doc.resolve(position)),
      )
      if (tr.selection.$from.parent.type.spec.code) throw Error('请在代码块外插入图片。')
      tr.replaceSelection(new Slice(Fragment.from(images), 0, 0))
      if (!tr.docChanged) throw Error('当前位置无法插入图片，请选择正文段落。')
      view.dispatch(tr.scrollIntoView())
      view.focus()
    } catch (e) {
      if (!view.isDestroyed) setImageError(e instanceof Error ? e.message : String(e))
    }
  }

  useEffect(() => {
    let disposed = false
    const source = initial.current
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
          nodeViews: { image: imageView },
          handleDOMEvents: {
            paste(view, event) {
              const files = Array.from(event.clipboardData?.files ?? [])
              if (!view.editable || !files.some((f) => f.type.startsWith('image/'))) return false
              event.preventDefault()
              void insertImages(instance, files)
              return true
            },
            drop(view, event) {
              const files = Array.from(event.dataTransfer?.files ?? [])
              if (!files.length) return false
              event.preventDefault()
              const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
              void insertImages(instance, files, at?.pos)
              return true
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
                let items = headingsOf(view.state.doc)
                setHeadings(items)
                setCurrent(items[0]?.pos === 0 ? 0 : -1)
                return {
                  update(next, prev) {
                    if (disposed || !editable) return
                    const { doc, selection } = next.state
                    setLevel(Number(selection.$from.parent.attrs.level) || 0)
                    if (doc !== prev.doc) {
                      items = headingsOf(doc)
                      setHeadings(items)
                      const value = serialize(doc)
                      if (value === last) return
                      last = value
                      change.current(value === original ? source : prefix + value)
                    }
                    const after = items.findIndex((h) => h.pos > selection.from)
                    setCurrent((after < 0 ? items.length : after) - 1)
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
  }, [editable, autoFocus, prefix])
  if (error)
    return (
      <div className="preview-status" role="alert">
        无法解析此 Markdown，请下载原文件检查格式。
      </div>
    )
  function focus() {
    editor?.ctx.get(editorViewCtx).focus()
  }
  function trackHeading() {
    if (!editor || !host.current || !headings.length) return
    const view = editor.ctx.get(editorViewCtx)
    const top = host.current.getBoundingClientRect().top + 48
    let start = 0, end = headings.length
    while (start < end) {
      const mid = (start + end) >> 1
      const node = view.nodeDOM(headings[mid].pos)
      if (node instanceof HTMLElement && node.getBoundingClientRect().top <= top) start = mid + 1
      else end = mid
    }
    setCurrent(start - 1)
  }
  function jump(index: number) {
    if (!editor) return
    const view = editor.ctx.get(editorViewCtx)
    const pos = headings[index].pos
    if (editable) {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1)))
      view.focus()
    }
    const heading = view.nodeDOM(pos)
    if (heading instanceof HTMLElement) heading.scrollIntoView?.({ block: 'start' })
    setCurrent(index)
  }
  return (
    <DocumentOutline
      side="left"
      title="标题目录"
      emptyLabel="暂无标题"
      items={headings}
      current={current}
      onSelect={jump}
    >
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
            <button
              type="button"
              title="插入图片"
              aria-label="插入图片"
              disabled={!editor}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => picker.current?.click()}
            >
              <ImagePlus size={16} />
            </button>
            <input
              type="file"
              ref={picker}
              hidden
              multiple
              accept={imageTypes.join(',')}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? [])
                e.target.value = ''
                if (editor) void insertImages(editor, files)
              }}
            />
          </div>
        )}
        {imageError && (
          <div className="asset-alert" role="alert">
            {imageError}
            <button className="project-btn" onClick={() => setImageError('')}>
              关闭
            </button>
          </div>
        )}
        <div
          className="asset-body md-body"
          ref={host}
          onScroll={trackHeading}
          onClick={(e) => {
            if (e.target === host.current) focus()
          }}
        />
      </div>
    </DocumentOutline>
  )
}
