import { ReadingContext } from '../preview/reading'
import { useContext, useEffect, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { EditorView } from '@codemirror/view'
import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import { languages } from '@codemirror/language-data'

export function CodePreview({ path, value }: { path: string; value: string }) {
  const { target, locate } = useContext(ReadingContext)
  const [view, setView] = useState<EditorView>()
  useEffect(() => {
    const range = /^L(\d+)(?:-L(\d+))?$/.exec(target?.anchor ?? '')
    if (!view || !range) return
    const start = Number(range[1])
    const end = Number(range[2] ?? start)
    if (!start || end < start || end > view.state.doc.lines) return
    const { from } = view.state.doc.line(start)
    const { to } = view.state.doc.line(end)
    view.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    })
    locate({ anchor: target?.anchor, excerpt: view.state.doc.sliceString(from, to) })
  }, [view, target, locate])
  const [language, setLanguage] = useState<LanguageSupport | null>(null)

  useEffect(() => {
    let active = true
    setLanguage(null)
    const name = path.split(/[\\/]/).pop() ?? path
    const description = LanguageDescription.matchFilename(languages, name)
    if (description) {
      void description.load().then((support) => {
        if (active) setLanguage(support)
      })
    }
    return () => {
      active = false
    }
  }, [path])

  return (
    <CodeMirror
      className="code-preview"
      onCreateEditor={setView}
      onUpdate={(update) => {
        if (!update.selectionSet) return
        const { doc, selection } = update.state
        const { from, to } = selection.main
        const first = doc.lineAt(from).number
        const last = doc.lineAt(to).number
        locate({ anchor: 'L' + first + (first !== last ? '-L' + last : ''), excerpt: doc.sliceString(from, to) })
      }}
      value={value}
      height="100%"
      editable={false}
      readOnly
      basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: true }}
      extensions={[EditorView.lineWrapping, ...(language ? [language] : [])]}
    />
  )
}
