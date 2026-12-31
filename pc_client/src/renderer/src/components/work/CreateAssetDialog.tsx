import { useRef, useState, type FormEvent } from 'react'
import type { Asset } from '@shared/models/project_asset'
import { AppDialog } from '../AppDialog'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { assetSize } from './AssetDocument'
import { readDataUrl } from './assetFiles'
import { trail } from './assetView'

export const accept = '.md,.markdown,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.pdf'

export type AssetCreation = { action: 'folder' | 'file' | 'upload'; parent: string; files?: File[] }

export function CreateAssetDialog({
  dialog,
  assets,
  title,
  project,
  close,
  created,
}: {
  dialog: AssetCreation
  assets: Asset[]
  title: string
  project: string | null
  close: () => void
  created: (id: string) => void
}) {
  const { action, parent } = dialog
  const path = trail(new Map(assets.map(a=>[a.id,a])),parent)
  const destination = parent ? (path.at(-1)?.id===parent ? path.map(a=>a.name).join(' / ') : '文件夹已移除') : '全部文件'
  const [uploads, setUploads] = useState(dialog.files ?? [])
  const [issue, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const heading =
    action === 'folder'
      ? '新建文件夹'
      : action === 'file'
        ? '新建 Markdown 文档'
        : project === null
          ? '导入文件'
          : '上传到项目'
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (parent && !assets.some((a) => a.id === parent)) return fail('文件夹已移除，请重新选择')
    fail('')
    setBusy(true)
    try {
      const create = (fields: Record<string, unknown>) =>
        window.api.workRequest({ op: 'asset_create', project, parent, ...fields }) as Promise<{ id: string }>
      let id = ''
      if (action === 'upload') {
        for (const file of uploads) {
          if (!accept.split(',').some((ext) => file.name.toLowerCase().endsWith(ext)))
            throw Error('不支持的文件格式：' + file.name)
        }
        for (const file of uploads) {
          const result = await create({
            kind: 'file',
            name: file.name,
            data: (await readDataUrl(file)).split(',')[1],
            confirm: true,
          })
          if (!id) id = result.id
          setUploads((rest) => rest.slice(1))
        }
      } else {
        let name = field.current!.value.trim()
        if (!name) throw Error('请输入名称')
        if (action === 'file' && !/\.(md|markdown)$/i.test(name)) name += '.md'
        id = (await create({ kind: action, name })).id
      }
      created(id)
    } catch (error) {
      fail(String(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AppDialog title={heading} className="asset-dialog" busy={busy} onClose={close}>
      <form className="ui-form" onSubmit={submit}>
        <small>保存到　{title} / {destination}</small>
        {action === 'upload' ? (
          <>
            <ul>
              {uploads.map((f, i) => (
                <li key={i}>
                  <FileTypeIcon path={f.name} size={19} />
                  <span>{f.name}</span>
                  <small>{assetSize(f.size)}</small>
                </li>
              ))}
            </ul>
            <p>
              {project === null ? '文件仅保存在本机。' : '确认后先保存到本机，再后台同步给项目成员。'}支持
              Markdown、PDF、Word、Excel、PPT。
            </p>
          </>
        ) : (
          <label>
            {action === 'file' ? '文档名称' : '文件夹名称'}
            <input
              required
              disabled={busy}
              ref={field}
              maxLength={action === 'file' ? 117 : 120}
              placeholder={action === 'file' ? '输入名称，自动添加 .md' : '输入文件夹名称'}
            />
          </label>
        )}
        {issue && <p role="alert">{issue}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={() => close()}>
            取消
          </button>
          <button className="ink-btn" disabled={busy}>
            {busy
              ? action === 'upload'
                ? '保存中 · 剩余 ' + uploads.length + ' 份'
                : '正在保存…'
              : action === 'upload'
                ? project === null
                  ? '确认导入'
                  : '确认上传'
                : '创建'}
          </button>
        </footer>
      </form>
    </AppDialog>
  )
}
