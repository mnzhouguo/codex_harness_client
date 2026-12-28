import { previewKind } from '@shared/filePreviewKind'
import { PanelRightOpen, X } from 'lucide-react'
import { openDeliveryFile, openSnippet, useAppStore } from '../../stores/app_store'
import { FileTypeIcon } from '../preview/FileTypeIcon'
import { locationLabel, readQuotes } from '../preview/reading'
import './reader-link.css'

export function SnippetLink({ language, source, card = false }: {
  language: string
  source: string
  card?: boolean
}) {
  const ext = language.toLowerCase()
  const aliases: Record<string, string> = { markdown: 'md', typescript: 'ts', javascript: 'js', python: 'py', shell: 'sh' }
  const suffix = Object.hasOwn(aliases, ext) ? aliases[ext] : /^[a-z0-9]{1,12}$/.test(ext) ? ext : 'txt'
  const name = suffix === 'md' ? 'Markdown' : suffix.toUpperCase()
  const path = '消息片段.' + (['code','markdown','html','text'].includes(previewKind('s.' + suffix)) ? suffix : 'txt')
  return (
    <button
      type="button"
      className={card ? 'snippet-card' : 'snippet-link'}
      onClick={() => openSnippet(path, source)}
      aria-label={'在右侧查看 ' + name + ' 片段'}
      title="在右侧查看"
    >
      {card && <>
        <FileTypeIcon path={path} size={31} />
        <span><strong>{name} 片段</strong><small>{source.split('\n').length} 行 · 在右侧查看</small></span>
      </>}
      <PanelRightOpen size={16} />
    </button>
  )
}

export function QuotedMessage({ text, remove }: { text: string; remove?: () => void }) {
  const { quotes, body } = readQuotes(text)
  const activeId = useAppStore((s) => s.activeId)
  return <>
    {quotes.map(({ path, anchor, excerpt, snippet }, i) => {
      const name = path.split(/[\\/]/).pop()
      const title = [name, locationLabel(anchor)].filter(Boolean).join(' · ')
      return (
        <div className="message-quote" key={i}>
          <button
            type="button"
            disabled={snippet && !excerpt}
            title={[path, excerpt].filter(Boolean).join('\n')}
            onClick={() => snippet
              ? openSnippet('引用节选.txt', excerpt)
              : void openDeliveryFile(activeId, path, undefined, true, anchor)}
          >
            <FileTypeIcon path={path} size={21} />
            <span><strong>{title}</strong>{excerpt && <small>{excerpt}</small>}</span>
          </button>
          {remove && <button type="button" aria-label={'移除引用 ' + title} onClick={remove}><X size={14} /></button>}
        </div>
      )
    })}
    {body && <div className="user-bubble">{body}</div>}
  </>
}
