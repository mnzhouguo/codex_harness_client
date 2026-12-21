import { useEffect, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { EditorView } from '@codemirror/view'
import { LanguageDescription, type LanguageSupport } from '@codemirror/language'
import { languages } from '@codemirror/language-data'

export function CodePreview({ path, value }: { path: string; value: string }) {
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
      value={value}
      height="100%"
      editable={false}
      readOnly
      basicSetup={{ lineNumbers: true, foldGutter: true, highlightActiveLine: false }}
      extensions={[EditorView.lineWrapping, ...(language ? [language] : [])]}
    />
  )
}
