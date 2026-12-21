import CodeMirror from '@uiw/react-codemirror'
import { EditorView } from '@codemirror/view'

export function SourceEditor({
  value,
  onChange,
}: {
  value: string
  onChange: (v: string) => void
}) {
  return (
    <CodeMirror
      value={value}
      height="100%"
      basicSetup={{ lineNumbers: false, foldGutter: false, highlightActiveLine: false }}
      extensions={[EditorView.lineWrapping]}
      onChange={onChange}
    />
  )
}
