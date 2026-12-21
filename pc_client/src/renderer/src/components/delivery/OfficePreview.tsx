import { useEffect, useMemo, useRef, useState } from 'react'
import { DocxEditorViewer, setWasmSource, useDocxEditor } from '@extend-ai/react-docx'
import docxWasmUrl from '@extend-ai/react-docx/docx_wasm_bg.wasm?url'
import { XlsxViewer } from '@extend-ai/react-xlsx'
import { ReactPptxViewer } from '@extend-ai/react-pptx'
import '@extend-ai/react-pptx/styles.css'

// 打包后的页面通过 file:// 加载。库遇到 file: 地址时会改用 Node 的文件读取，而渲染进程不能使用它，
// 因此直接提供 wasm 地址，让它通过 fetch 读取。
setWasmSource(new URL(docxWasmUrl, document.baseURI).href)

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
}

function DocxPreview({ data, name }: { data: Uint8Array; name: string }) {
  const editor = useDocxEditor()
  const editorRef = useRef(editor)
  editorRef.current = editor
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setError('')
    editorRef.current.importDocxFile(new File([toArrayBuffer(data)], name)).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason))
    })
    return () => {
      active = false
    }
  }, [data, name])
  const message = error || editor.importError?.message
  return (
    <div className="office-preview docx-preview">
      {message ? (
        <div className="preview-status">无法预览这个文档：{message}</div>
      ) : (
        <DocxEditorViewer editor={editor} mode="read-only" defaultZoom="fit-width" loadingState={<div className="preview-status">正在加载文档…</div>} />
      )}
    </div>
  )
}

export function OfficePreview({
  kind,
  data,
  name,
}: {
  kind: 'docx' | 'xlsx' | 'pptx'
  data: Uint8Array
  name: string
}) {
  const buffer = useMemo(() => toArrayBuffer(data), [data])
  if (kind === 'docx') return <DocxPreview data={data} name={name} />
  if (kind === 'xlsx') {
    return (
      <div className="office-preview xlsx-preview">
        <XlsxViewer
          file={buffer}
          fileName={name}
          height="100%"
          readOnly
          loadingState={<div className="preview-status">正在加载表格…</div>}
          errorState={(error) => <div className="preview-status">无法预览这个表格：{error.message}</div>}
        />
      </div>
    )
  }
  return (
    <div className="office-preview pptx-preview">
      <ReactPptxViewer
        source={buffer}
        height="100%"
        defaultZoom="fit-width"
        showToolbar
        showThumbnails
        renderLoading={() => <div className="preview-status">正在加载演示文稿…</div>}
        renderError={(error) => <div className="preview-status">无法预览这个演示文稿：{error.message}</div>}
      />
    </div>
  )
}
